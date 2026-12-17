import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  hydrateMeetings,
  performLeaveMeeting,
} from "@/lib/supabase/meetings-server";
import { OrganizationMeeting } from "@/lib/supabase/types";

// GET /api/organization/meetings/[meetingId]
export async function GET(
  request: Request,
  context: { params: Promise<{ meetingId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { meetingId } = await context.params;
    const trimmedId = meetingId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid meeting ID." }, { status: 400 });
    }

    const { data: meetingRow, error } = await ctx.db
      .from("organization_meetings")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return missingTableResponse("organization_meetings");
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!meetingRow) {
      return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
    }

    const hydrated = await hydrateMeetings(ctx.db, ctx.organizationId, [
      meetingRow as OrganizationMeeting,
    ]);

    return NextResponse.json(
      { success: true, meeting: hydrated[0] || meetingRow },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load meeting.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

async function handleMeetingUpdate(
  request: Request,
  context: { params: Promise<{ meetingId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { meetingId } = await context.params;
    const trimmedId = meetingId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid meeting ID." }, { status: 400 });
    }

    const { data: existing, error: fetchErr } = await ctx.db
      .from("organization_meetings")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (fetchErr) {
      if (isMissingTableError(fetchErr)) {
        return missingTableResponse("organization_meetings");
      }
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
    }

    const meeting = existing as OrganizationMeeting;
    const body = await request.json().catch(() => ({}));
    const action = typeof body.action === "string" ? body.action.trim() : "";
    const requestedStatus =
      body.status === "live" || body.status === "ended" ? body.status : null;
    const nowIso = new Date().toISOString();

    if (action === "leave") {
      const updated = await performLeaveMeeting(
        ctx.db,
        ctx.organizationId,
        meeting,
        ctx.currentMember
      );
      return NextResponse.json({ success: true, meeting: updated }, { status: 200 });
    }

    if (action === "end" || requestedStatus === "ended") {
      await Promise.all([
        ctx.db
          .from("organization_meetings")
          .update({
            status: "ended",
            ended_at: nowIso,
            updated_at: nowIso,
          })
          .eq("id", trimmedId)
          .eq("organization_id", ctx.organizationId),
        ctx.db
          .from("organization_meeting_participants")
          .update({
            left_at: nowIso,
            is_screen_sharing: false,
          })
          .eq("meeting_id", trimmedId)
          .eq("organization_id", ctx.organizationId)
          .is("left_at", null),
      ]);

      const { data: endedRow } = await ctx.db
        .from("organization_meetings")
        .select("*")
        .eq("id", trimmedId)
        .maybeSingle();

      const hydrated = endedRow
        ? await hydrateMeetings(ctx.db, ctx.organizationId, [
            endedRow as OrganizationMeeting,
          ])
        : [];

      return NextResponse.json(
        { success: true, meeting: hydrated[0] || endedRow || meeting },
        { status: 200 }
      );
    }

    if (action === "update_state") {
      const stateUpdate: Record<string, unknown> = {};
      if (typeof body.is_muted === "boolean") stateUpdate.is_muted = body.is_muted;
      if (typeof body.is_camera_off === "boolean") {
        stateUpdate.is_camera_off = body.is_camera_off;
      }
      if (typeof body.is_screen_sharing === "boolean") {
        stateUpdate.is_screen_sharing = body.is_screen_sharing;
      }

      if (Object.keys(stateUpdate).length > 0) {
        await ctx.db
          .from("organization_meeting_participants")
          .update(stateUpdate)
          .eq("meeting_id", trimmedId)
          .eq("organization_id", ctx.organizationId)
          .eq("member_id", ctx.currentMember.id);
      }

      const hydrated = await hydrateMeetings(ctx.db, ctx.organizationId, [meeting]);
      return NextResponse.json(
        { success: true, meeting: hydrated[0] || meeting },
        { status: 200 }
      );
    }

    // Default / action === "join" or requestedStatus === "live"
    const nextStatus = meeting.status === "ended" && action !== "join" ? "ended" : "live";
    const { data: liveRow } = await ctx.db
      .from("organization_meetings")
      .update({
        status: nextStatus,
        ended_at: nextStatus === "live" ? null : meeting.ended_at,
        updated_at: nowIso,
      })
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .select("*")
      .single();

    await ctx.db
      .from("organization_meeting_participants")
      .upsert(
        {
          meeting_id: trimmedId,
          organization_id: ctx.organizationId,
          member_id: ctx.currentMember.id,
          joined_at: nowIso,
          left_at: null,
          is_muted: Boolean(body.is_muted ?? false),
          is_camera_off: Boolean(body.is_camera_off ?? false),
          is_screen_sharing: false,
        },
        { onConflict: "meeting_id,member_id" }
      );

    if (ctx.currentMember.user_id) {
      await ctx.db
        .from("user_presence")
        .update({
          presence_status: "in_meeting",
          last_seen_at: nowIso,
        })
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", ctx.currentMember.user_id)
        .then(() => null);
    }

    const hydrated = await hydrateMeetings(ctx.db, ctx.organizationId, [
      (liveRow as OrganizationMeeting) || meeting,
    ]);

    return NextResponse.json(
      { success: true, meeting: hydrated[0] || liveRow || meeting },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update meeting.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/meetings/[meetingId] - Join, leave, update participant media state, or end meeting
export async function PATCH(
  request: Request,
  context: { params: Promise<{ meetingId: string }> }
) {
  return handleMeetingUpdate(request, context);
}

// POST /api/organization/meetings/[meetingId] - Supports navigator.sendBeacon cleanup on tab close
export async function POST(
  request: Request,
  context: { params: Promise<{ meetingId: string }> }
) {
  return handleMeetingUpdate(request, context);
}
