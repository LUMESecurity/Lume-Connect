import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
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
import {
  CalendarEventStatus,
  OrganizationEvent,
  OrganizationEventReminder,
} from "@/lib/supabase/types";

const VALID_EVENT_STATUSES: CalendarEventStatus[] = ["scheduled", "cancelled"];

// GET /api/organization/calendar/events/[eventId]
export async function GET(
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

    const { data: eventRow, error: fetchError } = await ctx.db
      .from("organization_events")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (fetchError) {
      if (isMissingTableError(fetchError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    if (!eventRow) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    const { events } = await hydrateOrganizationEvents(
      ctx.db,
      ctx.organizationId,
      ctx.currentMember.id,
      [eventRow as OrganizationEvent]
    );

    return NextResponse.json(
      { success: true, event: events[0] || eventRow },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load event";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/calendar/events/[eventId]
// Updates event details, reschedules, cancels, updates invitees, and recalculates/stops reminders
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

    const { data: existingData, error: fetchError } = await ctx.db
      .from("organization_events")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (fetchError) {
      if (isMissingTableError(fetchError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    if (!existingData) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    const existing = existingData as OrganizationEvent;
    const isCreator = existing.created_by === ctx.currentMember.id;
    if (!isCreator && !isOrgAdminContext(ctx)) {
      return NextResponse.json(
        { error: "Only the event creator or an organization admin can modify this event." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const nowIso = new Date().toISOString();
    const updates: Record<string, unknown> = {
      updated_at: nowIso,
    };

    if (body.title !== undefined) {
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) {
        return NextResponse.json(
          { error: "Meeting title cannot be empty." },
          { status: 400 }
        );
      }
      updates.title = title;
    }

    if (body.description !== undefined) {
      updates.description =
        typeof body.description === "string" ? body.description.trim() || null : null;
    }

    if (body.is_all_day !== undefined) {
      updates.is_all_day = Boolean(body.is_all_day);
    }

    let nextStartIso = existing.start_at;
    let nextEndIso = existing.end_at;
    const startChangedOrProvided =
      body.start_at !== undefined || body.end_at !== undefined;

    if (startChangedOrProvided) {
      const timeRange = parseEventTimeRange(
        body.start_at ?? existing.start_at,
        body.end_at ?? existing.end_at
      );
      if (timeRange.error || !timeRange.startIso || !timeRange.endIso) {
        return NextResponse.json(
          { error: timeRange.error || "Invalid event dates." },
          { status: 400 }
        );
      }
      nextStartIso = timeRange.startIso;
      nextEndIso = timeRange.endIso;
      updates.start_at = nextStartIso;
      updates.end_at = nextEndIso;
    }

    if (body.meeting_url !== undefined) {
      const urlValidation = validateMeetingUrl(body.meeting_url);
      if (urlValidation.error) {
        return NextResponse.json({ error: urlValidation.error }, { status: 400 });
      }
      updates.meeting_url = urlValidation.url;
    }

    let nextStatus: CalendarEventStatus = existing.status;
    if (body.status !== undefined) {
      if (!VALID_EVENT_STATUSES.includes(body.status)) {
        return NextResponse.json(
          { error: "Status must be 'scheduled' or 'cancelled'." },
          { status: 400 }
        );
      }
      nextStatus = body.status;
      updates.status = nextStatus;
    }

    // Validate invitees if provided before applying database writes
    const rawInvitees = body.attendee_ids ?? body.invitee_ids;
    let targetAttendeeIds: string[] | null = null;
    if (rawInvitees !== undefined) {
      const { memberIds, error: inviteError } = await verifySameOrgActiveMembers(
        ctx.db,
        ctx.organizationId,
        rawInvitees
      );
      if (inviteError) {
        return NextResponse.json({ error: inviteError }, { status: 400 });
      }
      const set = new Set<string>(memberIds);
      if (existing.created_by) {
        set.add(existing.created_by);
      } else {
        set.add(ctx.currentMember.id);
      }
      targetAttendeeIds = Array.from(set);
    }

    const { data: updatedData, error: updateError } = await ctx.db
      .from("organization_events")
      .update(updates)
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .select("*")
      .single();

    if (updateError) {
      if (isMissingTableError(updateError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    // Sync attendees if attendee_ids was provided
    let newlyAddedAttendeeIds: string[] = [];
    if (targetAttendeeIds !== null) {
      const { data: currentAttendeeRows } = await ctx.db
        .from("organization_event_attendees")
        .select("id, user_id")
        .eq("event_id", trimmedId)
        .eq("organization_id", ctx.organizationId);

      const currentIds = new Set(
        ((currentAttendeeRows as { id: string; user_id: string }[]) || []).map(
          (r) => r.user_id
        )
      );
      const targetSet = new Set(targetAttendeeIds);

      const toAdd = targetAttendeeIds.filter((id) => !currentIds.has(id));
      newlyAddedAttendeeIds = toAdd;
      const toRemove = Array.from(currentIds).filter((id) => !targetSet.has(id));

      if (toRemove.length > 0) {
        await ctx.db
          .from("organization_event_attendees")
          .delete()
          .eq("event_id", trimmedId)
          .eq("organization_id", ctx.organizationId)
          .in("user_id", toRemove);

        await ctx.db
          .from("organization_event_reminders")
          .delete()
          .eq("event_id", trimmedId)
          .eq("organization_id", ctx.organizationId)
          .in("user_id", toRemove);
      }

      if (toAdd.length > 0) {
        await ctx.db.from("organization_event_attendees").insert(
          toAdd.map((memberId) => ({
            event_id: trimmedId,
            organization_id: ctx.organizationId,
            user_id: memberId,
            rsvp_status:
              memberId === existing.created_by || memberId === ctx.currentMember.id
                ? "accepted"
                : "pending",
            updated_at: nowIso,
          }))
        );
      }
    }

    // Handle reminder recalculation or clearing on cancel
    if (nextStatus === "cancelled") {
      await ctx.db
        .from("organization_event_reminders")
        .delete()
        .eq("event_id", trimmedId)
        .eq("organization_id", ctx.organizationId);
    } else {
      const { data: attendeeRows } = await ctx.db
        .from("organization_event_attendees")
        .select("user_id")
        .eq("event_id", trimmedId)
        .eq("organization_id", ctx.organizationId);

      const allAttendeeIds =
        targetAttendeeIds ??
        ((attendeeRows as { user_id: string }[]) || []).map((r) => r.user_id);

      if (body.reminder_minutes !== undefined) {
        const sanitizedMinutes = sanitizeReminderMinutes(body.reminder_minutes);
        // Replace current caller's reminders with newly selected presets
        await ctx.db
          .from("organization_event_reminders")
          .delete()
          .eq("event_id", trimmedId)
          .eq("organization_id", ctx.organizationId)
          .eq("user_id", ctx.currentMember.id);

        if (sanitizedMinutes.length > 0) {
          await ctx.db.from("organization_event_reminders").insert(
            sanitizedMinutes.map((mins) => ({
              event_id: trimmedId,
              organization_id: ctx.organizationId,
              user_id: ctx.currentMember.id,
              minutes_before: mins,
              remind_at: computeRemindAt(nextStartIso, mins),
              dismissed_at: null,
              snoozed_until: null,
            }))
          );
        }

        // Also seed reminders for any newly added attendees when no reminders exist for them
        for (const attendeeId of allAttendeeIds) {
          if (attendeeId === ctx.currentMember.id) continue;
          const { data: existingRem } = await ctx.db
            .from("organization_event_reminders")
            .select("id")
            .eq("event_id", trimmedId)
            .eq("user_id", attendeeId)
            .limit(1);

          if (!existingRem || existingRem.length === 0) {
            const seedMins =
              sanitizedMinutes.length > 0
                ? sanitizedMinutes
                : DEFAULT_REMINDER_MINUTES;
            await ctx.db.from("organization_event_reminders").insert(
              seedMins.map((mins) => ({
                event_id: trimmedId,
                organization_id: ctx.organizationId,
                user_id: attendeeId,
                minutes_before: mins,
                remind_at: computeRemindAt(nextStartIso, mins),
                dismissed_at: null,
                snoozed_until: null,
              }))
            );
          }
        }
      }

      // If start_at changed (or event restored from cancelled), recalculate remind_at for all reminders
      const startTimeChanged = nextStartIso !== existing.start_at;
      const restoredFromCancelled =
        existing.status === "cancelled" && nextStatus === "scheduled";

      if (startTimeChanged || restoredFromCancelled) {
        const { data: currentReminders } = await ctx.db
          .from("organization_event_reminders")
          .select("*")
          .eq("event_id", trimmedId)
          .eq("organization_id", ctx.organizationId);

        const rows = (currentReminders as OrganizationEventReminder[]) || [];
        if (rows.length > 0) {
          await Promise.all(
            rows.map((rem) =>
              ctx.db
                .from("organization_event_reminders")
                .update({
                  remind_at: computeRemindAt(nextStartIso, rem.minutes_before),
                  dismissed_at: null,
                  snoozed_until: null,
                })
                .eq("id", rem.id)
                .eq("organization_id", ctx.organizationId)
            )
          );
        } else if (restoredFromCancelled && allAttendeeIds.length > 0) {
          await ctx.db.from("organization_event_reminders").insert(
            allAttendeeIds.flatMap((memberId) =>
              DEFAULT_REMINDER_MINUTES.map((mins) => ({
                event_id: trimmedId,
                organization_id: ctx.organizationId,
                user_id: memberId,
                minutes_before: mins,
                remind_at: computeRemindAt(nextStartIso, mins),
                dismissed_at: null,
                snoozed_until: null,
              }))
            )
          );
        }
      }
    }

    const { events } = await hydrateOrganizationEvents(
      ctx.db,
      ctx.organizationId,
      ctx.currentMember.id,
      [updatedData as OrganizationEvent]
    );

    const hydratedEvent = events[0] || (updatedData as OrganizationEvent);
    const actorName =
      ctx.currentMember.display_name?.trim() ||
      ctx.currentMember.email.split("@")[0] ||
      "A teammate";

    const attendeeIdsForNotif =
      targetAttendeeIds ??
      (hydratedEvent.attendees?.map((a) => a.user_id) || []);

    const whenLabel = updatedData.is_all_day
      ? new Date(updatedData.start_at).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      : new Date(updatedData.start_at).toLocaleString("en-US", {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        });

    if (nextStatus === "cancelled" && existing.status !== "cancelled") {
      await createOrganizationNotifications({
        db: ctx.db,
        organizationId: ctx.organizationId,
        actorId: ctx.currentMember.id,
        recipientIds: attendeeIdsForNotif,
        type: "meeting_invite",
        title: `Meeting cancelled: ${updatedData.title}`,
        body: `${actorName} cancelled the meeting scheduled for ${whenLabel}.`,
        linkUrl: "/organization/calendar",
        referenceId: trimmedId,
      });
    } else if (nextStatus === "scheduled") {
      if (newlyAddedAttendeeIds.length > 0) {
        await createOrganizationNotifications({
          db: ctx.db,
          organizationId: ctx.organizationId,
          actorId: ctx.currentMember.id,
          recipientIds: newlyAddedAttendeeIds,
          type: "meeting_invite",
          title: `Meeting invite: ${updatedData.title}`,
          body: `${actorName} invited you for ${whenLabel}.`,
          linkUrl: `/organization/calendar?eventId=${trimmedId}`,
          referenceId: trimmedId,
        });
      }

      const timeChanged =
        nextStartIso !== existing.start_at || nextEndIso !== existing.end_at;
      const detailsChanged =
        (updates.title !== undefined && updates.title !== existing.title) ||
        (updates.description !== undefined &&
          updates.description !== existing.description) ||
        (updates.meeting_url !== undefined &&
          updates.meeting_url !== existing.meeting_url) ||
        (updates.is_all_day !== undefined &&
          updates.is_all_day !== existing.is_all_day) ||
        existing.status === "cancelled";

      if (timeChanged || detailsChanged) {
        const newlyAddedSet = new Set(newlyAddedAttendeeIds);
        const existingAttendees = attendeeIdsForNotif.filter(
          (id) => !newlyAddedSet.has(id)
        );
        if (existingAttendees.length > 0) {
          await createOrganizationNotifications({
            db: ctx.db,
            organizationId: ctx.organizationId,
            actorId: ctx.currentMember.id,
            recipientIds: existingAttendees,
            type: "meeting_invite",
            title: timeChanged
              ? `Meeting rescheduled: ${updatedData.title}`
              : `Meeting updated: ${updatedData.title}`,
            body: timeChanged
              ? `${actorName} rescheduled this meeting to ${whenLabel}.`
              : `${actorName} updated the details for this meeting (${whenLabel}).`,
            linkUrl: "/organization/calendar",
            referenceId: trimmedId,
          });
        }
      }
    }

    return NextResponse.json(
      { success: true, event: hydratedEvent },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update event";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/organization/calendar/events/[eventId]
// Permanently deletes an event (cascading attendees and reminders) for creator or org_admin
export async function DELETE(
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

    const { data: existingData, error: fetchError } = await ctx.db
      .from("organization_events")
      .select("id, title, start_at, is_all_day, created_by")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (fetchError) {
      if (isMissingTableError(fetchError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    if (!existingData) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    const isCreator = existingData.created_by === ctx.currentMember.id;
    if (!isCreator && !isOrgAdminContext(ctx)) {
      return NextResponse.json(
        { error: "Only the event creator or an organization admin can delete this event." },
        { status: 403 }
      );
    }

    // Fetch attendees before cascade delete so teammates can be notified
    const { data: attendeeRows } = await ctx.db
      .from("organization_event_attendees")
      .select("user_id")
      .eq("event_id", trimmedId)
      .eq("organization_id", ctx.organizationId);

    const attendeeIds = ((attendeeRows as { user_id: string }[]) || []).map(
      (r) => r.user_id
    );

    const { error: deleteError } = await ctx.db
      .from("organization_events")
      .delete()
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId);

    if (deleteError) {
      if (isMissingTableError(deleteError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    if (attendeeIds.length > 0) {
      const actorName =
        ctx.currentMember.display_name?.trim() ||
        ctx.currentMember.email.split("@")[0] ||
        "A teammate";
      const whenLabel = existingData.is_all_day
        ? new Date(existingData.start_at).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : new Date(existingData.start_at).toLocaleString("en-US", {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          });
      await createOrganizationNotifications({
        db: ctx.db,
        organizationId: ctx.organizationId,
        actorId: ctx.currentMember.id,
        recipientIds: attendeeIds,
        type: "meeting_invite",
        title: `Meeting cancelled: ${existingData.title}`,
        body: `${actorName} cancelled the meeting scheduled for ${whenLabel}.`,
        linkUrl: "/organization/calendar",
        referenceId: trimmedId,
      });
    }

    return NextResponse.json({ success: true, id: trimmedId }, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to delete event";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
