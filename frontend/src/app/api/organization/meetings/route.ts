import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  buildOrgMeetingUrls,
  hydrateMeetings,
} from "@/lib/supabase/meetings-server";
import {
  OrganizationEvent,
  OrganizationMeeting,
  OrganizationMeetingStatus,
  OrganizationMeetingType,
} from "@/lib/supabase/types";

// GET /api/organization/meetings
// Lists active/recent org Jitsi meetings (with participants) + upcoming scheduled calendar meetings
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { data: meetingsData, error: meetingsErr } = await ctx.db
      .from("organization_meetings")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (meetingsErr) {
      if (isMissingTableError(meetingsErr)) {
        return missingTableResponse("organization_meetings");
      }
      return NextResponse.json({ error: meetingsErr.message }, { status: 500 });
    }

    const hydratedMeetings = await hydrateMeetings(
      ctx.db,
      ctx.organizationId,
      (meetingsData as OrganizationMeeting[]) || []
    );

    // Also load upcoming scheduled calendar events so users can join them from /organization/meet
    let scheduledEvents: OrganizationEvent[] = [];
    const nowIso = new Date(Date.now() - 30 * 60_000).toISOString();
    const { data: eventsData, error: eventsErr } = await ctx.db
      .from("organization_events")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .eq("status", "scheduled")
      .gte("end_at", nowIso)
      .order("start_at", { ascending: true })
      .limit(20);

    if (!eventsErr && Array.isArray(eventsData)) {
      scheduledEvents = eventsData as OrganizationEvent[];
    }

    return NextResponse.json(
      {
        success: true,
        meetings: hydratedMeetings,
        scheduledEvents,
        currentMember: ctx.currentMember,
        organizationId: ctx.organizationId,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to load organization meetings.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/meetings
// Creates an org-scoped Jitsi meeting room (instant Meet Now or scheduled)
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const rawTitle = typeof body.title === "string" ? body.title.trim() : "";
    const meetingType: OrganizationMeetingType =
      body.meeting_type === "scheduled" ? "scheduled" : "instant";
    const status: OrganizationMeetingStatus =
      body.status === "scheduled" ? "scheduled" : "live";

    const eventId =
      typeof body.event_id === "string" && UUID_REGEX.test(body.event_id.trim())
        ? body.event_id.trim()
        : null;
    const channelId =
      typeof body.channel_id === "string" && UUID_REGEX.test(body.channel_id.trim())
        ? body.channel_id.trim()
        : null;

    if (eventId) {
      // Reuse existing live/scheduled meeting for this event if one already exists
      const { data: existingForEvent } = await ctx.db
        .from("organization_meetings")
        .select("*")
        .eq("organization_id", ctx.organizationId)
        .eq("event_id", eventId)
        .neq("status", "ended")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingForEvent) {
        const hydrated = await hydrateMeetings(ctx.db, ctx.organizationId, [
          existingForEvent as OrganizationMeeting,
        ]);
        return NextResponse.json(
          { success: true, meeting: hydrated[0] || existingForEvent },
          { status: 200 }
        );
      }
    }

    const title =
      rawTitle ||
      (meetingType === "scheduled" ? "Scheduled Team Meeting" : "Instant Team Call");

    const { roomName, meetingUrl } = buildOrgMeetingUrls(
      ctx.organizationId,
      title
    );

    const nowIso = new Date().toISOString();
    const { data: insertedMeeting, error: insertErr } = await ctx.db
      .from("organization_meetings")
      .insert({
        organization_id: ctx.organizationId,
        event_id: eventId,
        channel_id: channelId,
        title,
        room_name: roomName,
        meeting_url: meetingUrl,
        meeting_type: meetingType,
        status,
        created_by: ctx.currentMember.id,
        started_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();

    if (insertErr) {
      if (isMissingTableError(insertErr)) {
        return missingTableResponse("organization_meetings");
      }
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    const meetingRow = insertedMeeting as OrganizationMeeting;

    // Auto-join creator as active participant when launching a live Meet Now call
    if (status === "live") {
      const { error: partErr } = await ctx.db
        .from("organization_meeting_participants")
        .upsert(
          {
            meeting_id: meetingRow.id,
            organization_id: ctx.organizationId,
            member_id: ctx.currentMember.id,
            joined_at: nowIso,
            left_at: null,
            is_muted: false,
            is_camera_off: false,
            is_screen_sharing: false,
          },
          { onConflict: "meeting_id,member_id" }
        );

      if (partErr && isMissingTableError(partErr)) {
        return missingTableResponse("organization_meeting_participants");
      }
    }

    const hydrated = await hydrateMeetings(ctx.db, ctx.organizationId, [meetingRow]);

    return NextResponse.json(
      {
        success: true,
        meeting: hydrated[0] || meetingRow,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to create organization meeting.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
