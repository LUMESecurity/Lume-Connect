import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
} from "@/lib/supabase/org-api";
import { createOrganizationNotifications } from "@/lib/supabase/notifications-server";
import {
  computeRemindAt,
  DEFAULT_REMINDER_MINUTES,
  hydrateOrganizationEvents,
  isOrgAdminContext,
  parseEventTimeRange,
  sanitizeReminderMinutes,
  validateMeetingUrl,
  verifySameOrgActiveMembers,
} from "@/lib/supabase/calendar-server";
import { OrganizationEvent } from "@/lib/supabase/types";

// GET /api/organization/calendar/events
// Lists organization events (with attendees & current user RSVP/reminders) and active org members
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { searchParams } = new URL(request.url);
    const startParam = searchParams.get("start");
    const endParam = searchParams.get("end");
    const includeCancelled = searchParams.get("includeCancelled") !== "false";

    let query = ctx.db
      .from("organization_events")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .order("start_at", { ascending: true });

    if (!includeCancelled) {
      query = query.eq("status", "scheduled");
    }

    if (startParam && endParam) {
      const startDate = new Date(startParam);
      const endDate = new Date(endParam);
      if (!Number.isNaN(startDate.getTime()) && !Number.isNaN(endDate.getTime())) {
        query = query
          .gte("end_at", startDate.toISOString())
          .lte("start_at", endDate.toISOString());
      }
    }

    const { data: eventsData, error: eventsError } = await query;

    if (eventsError) {
      if (isMissingTableError(eventsError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: eventsError.message }, { status: 500 });
    }

    const { events, activeMembers } = await hydrateOrganizationEvents(
      ctx.db,
      ctx.organizationId,
      ctx.currentMember.id,
      (eventsData as OrganizationEvent[]) || []
    );

    return NextResponse.json(
      {
        success: true,
        events,
        members: activeMembers.length > 0 ? activeMembers : [ctx.currentMember],
        currentMemberId: ctx.currentMember.id,
        isOrgAdmin: isOrgAdminContext(ctx),
        organizationId: ctx.organizationId,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load calendar events";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/calendar/events
// Creates a new calendar event, invites active same-org members, and creates reminder rows
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const description =
      typeof body.description === "string" ? body.description.trim() || null : null;
    const isAllDay = Boolean(body.is_all_day);

    if (!title) {
      return NextResponse.json(
        { error: "Meeting title is required." },
        { status: 400 }
      );
    }

    const timeRange = parseEventTimeRange(body.start_at, body.end_at);
    if (timeRange.error || !timeRange.startIso || !timeRange.endIso) {
      return NextResponse.json(
        { error: timeRange.error || "Invalid event dates." },
        { status: 400 }
      );
    }

    const urlValidation = validateMeetingUrl(body.meeting_url);
    if (urlValidation.error) {
      return NextResponse.json({ error: urlValidation.error }, { status: 400 });
    }

    const rawInvitees = body.attendee_ids ?? body.invitee_ids ?? [];
    const { memberIds: verifiedInvitees, error: inviteError } =
      await verifySameOrgActiveMembers(ctx.db, ctx.organizationId, rawInvitees);

    if (inviteError) {
      return NextResponse.json({ error: inviteError }, { status: 400 });
    }

    const reminderMinutes =
      body.reminder_minutes !== undefined
        ? sanitizeReminderMinutes(body.reminder_minutes)
        : DEFAULT_REMINDER_MINUTES;

    const nowIso = new Date().toISOString();
    const { data: createdEvent, error: insertError } = await ctx.db
      .from("organization_events")
      .insert({
        organization_id: ctx.organizationId,
        created_by: ctx.currentMember.id,
        title,
        description,
        start_at: timeRange.startIso,
        end_at: timeRange.endIso,
        is_all_day: isAllDay,
        meeting_url: urlValidation.url,
        status: "scheduled",
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("*")
      .single();

    if (insertError) {
      if (isMissingTableError(insertError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    const eventRow = createdEvent as OrganizationEvent;

    // Build attendee rows: creator is auto-accepted; invited teammates start as pending
    const attendeeSet = new Set<string>([ctx.currentMember.id, ...verifiedInvitees]);
    const attendeePayload = Array.from(attendeeSet).map((memberId) => ({
      event_id: eventRow.id,
      organization_id: ctx.organizationId,
      user_id: memberId,
      rsvp_status: memberId === ctx.currentMember.id ? "accepted" : "pending",
      updated_at: nowIso,
    }));

    const { error: attendeesError } = await ctx.db
      .from("organization_event_attendees")
      .insert(attendeePayload);

    if (attendeesError) {
      if (isMissingTableError(attendeesError)) {
        return missingTableResponse("organization_event_attendees");
      }
      console.error("[Calendar POST] Failed inserting attendees:", attendeesError.message);
    }

    // Auto-create reminder rows for all attendees
    if (reminderMinutes.length > 0) {
      const reminderPayload = Array.from(attendeeSet).flatMap((memberId) =>
        reminderMinutes.map((mins) => ({
          event_id: eventRow.id,
          organization_id: ctx.organizationId,
          user_id: memberId,
          minutes_before: mins,
          remind_at: computeRemindAt(timeRange.startIso, mins),
          dismissed_at: null,
          snoozed_until: null,
        }))
      );

      const { error: reminderError } = await ctx.db
        .from("organization_event_reminders")
        .insert(reminderPayload);

      if (reminderError) {
        if (isMissingTableError(reminderError)) {
          return missingTableResponse("organization_event_reminders");
        }
        console.error("[Calendar POST] Failed inserting reminders:", reminderError.message);
      }
    }

    const { events } = await hydrateOrganizationEvents(
      ctx.db,
      ctx.organizationId,
      ctx.currentMember.id,
      [eventRow]
    );

    if (verifiedInvitees.length > 0) {
      const actorName =
        ctx.currentMember.display_name?.trim() ||
        ctx.currentMember.email.split("@")[0] ||
        "A teammate";
      const whenLabel = isAllDay
        ? new Date(timeRange.startIso).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : new Date(timeRange.startIso).toLocaleString("en-US", {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          });
      await createOrganizationNotifications({
        db: ctx.db,
        organizationId: ctx.organizationId,
        actorId: ctx.currentMember.id,
        recipientIds: verifiedInvitees,
        type: "meeting_invite",
        title: `Meeting invite: ${eventRow.title}`,
        body: `${actorName} invited you for ${whenLabel}.`,
        linkUrl: `/organization/calendar?eventId=${eventRow.id}`,
        referenceId: eventRow.id,
      });
    }

    return NextResponse.json(
      { success: true, event: events[0] || eventRow },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to create event";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
