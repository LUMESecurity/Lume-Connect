import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { hydrateOrganizationEvents } from "@/lib/supabase/calendar-server";
import { CalendarAttendeeRsvpStatus, OrganizationEvent } from "@/lib/supabase/types";

const ALLOWED_RSVP_RESPONSES: CalendarAttendeeRsvpStatus[] = [
  "accepted",
  "declined",
  "tentative",
];

// PATCH /api/organization/calendar/events/[eventId]/rsvp
// Allows invited teammates to update their RSVP status
export async function PATCH(
  request: Request,
  context: { params: Promise<{ eventId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { eventId } = await context.params;
    const trimmedId = eventId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid event ID." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const rsvpStatus = body.rsvp_status as CalendarAttendeeRsvpStatus;
    if (!ALLOWED_RSVP_RESPONSES.includes(rsvpStatus)) {
      return NextResponse.json(
        { error: "rsvp_status must be 'accepted', 'declined', or 'tentative'." },
        { status: 400 }
      );
    }

    const { data: eventRow, error: eventError } = await ctx.db
      .from("organization_events")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (eventError) {
      if (isMissingTableError(eventError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: eventError.message }, { status: 500 });
    }

    if (!eventRow) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    if ((eventRow as OrganizationEvent).status === "cancelled") {
      return NextResponse.json(
        { error: "Cannot update RSVP for a cancelled meeting." },
        { status: 400 }
      );
    }

    const { data: attendeeRow, error: attendeeCheckError } = await ctx.db
      .from("organization_event_attendees")
      .select("*")
      .eq("event_id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .eq("user_id", ctx.currentMember.id)
      .maybeSingle();

    if (attendeeCheckError) {
      if (isMissingTableError(attendeeCheckError)) {
        return missingTableResponse("organization_event_attendees");
      }
      return NextResponse.json({ error: attendeeCheckError.message }, { status: 500 });
    }

    if (!attendeeRow) {
      return NextResponse.json(
        { error: "You are not listed as an invitee on this meeting." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const { error: updateError } = await ctx.db
      .from("organization_event_attendees")
      .update({
        rsvp_status: rsvpStatus,
        updated_at: nowIso,
      })
      .eq("id", attendeeRow.id)
      .eq("organization_id", ctx.organizationId);

    if (updateError) {
      if (isMissingTableError(updateError)) {
        return missingTableResponse("organization_event_attendees");
      }
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    // If attendee declines, clear pending reminders for this user; if accepted/tentative, ensure a reminder exists if none yet
    if (rsvpStatus === "declined") {
      await ctx.db
        .from("organization_event_reminders")
        .update({ dismissed_at: nowIso, snoozed_until: null })
        .eq("event_id", trimmedId)
        .eq("organization_id", ctx.organizationId)
        .eq("user_id", ctx.currentMember.id);
    }

    const { events } = await hydrateOrganizationEvents(
      ctx.db,
      ctx.organizationId,
      ctx.currentMember.id,
      [eventRow as OrganizationEvent]
    );

    return NextResponse.json(
      {
        success: true,
        rsvp_status: rsvpStatus,
        event: events[0] || eventRow,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update RSVP";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
