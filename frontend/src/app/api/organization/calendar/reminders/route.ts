import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  OrganizationEvent,
  OrganizationEventReminder,
} from "@/lib/supabase/types";

// GET /api/organization/calendar/reminders
// Fetches due and upcoming active reminders for the authenticated user
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { data: reminderRows, error: remError } = await ctx.db
      .from("organization_event_reminders")
      .select("*")
      .eq("organization_id", ctx.organizationId)
      .eq("user_id", ctx.currentMember.id)
      .is("dismissed_at", null)
      .order("remind_at", { ascending: true });

    if (remError) {
      if (isMissingTableError(remError)) {
        return missingTableResponse("organization_event_reminders");
      }
      return NextResponse.json({ error: remError.message }, { status: 500 });
    }

    const reminders = (reminderRows as OrganizationEventReminder[]) || [];
    if (reminders.length === 0) {
      return NextResponse.json(
        { success: true, reminders: [], dueReminders: [] },
        { status: 200 }
      );
    }

    const eventIds = Array.from(new Set(reminders.map((r) => r.event_id)));
    const { data: eventRows, error: evError } = await ctx.db
      .from("organization_events")
      .select("id, title, start_at, end_at, is_all_day, meeting_url, status")
      .eq("organization_id", ctx.organizationId)
      .eq("status", "scheduled")
      .in("id", eventIds);

    if (evError) {
      if (isMissingTableError(evError)) {
        return missingTableResponse("organization_events");
      }
      return NextResponse.json({ error: evError.message }, { status: 500 });
    }

    const eventMap = new Map<
      string,
      Pick<
        OrganizationEvent,
        "id" | "title" | "start_at" | "end_at" | "is_all_day" | "meeting_url" | "status"
      >
    >();
    for (const ev of (eventRows as OrganizationEvent[]) || []) {
      eventMap.set(ev.id, {
        id: ev.id,
        title: ev.title,
        start_at: ev.start_at,
        end_at: ev.end_at,
        is_all_day: ev.is_all_day,
        meeting_url: ev.meeting_url,
        status: ev.status,
      });
    }

    const nowMs = Date.now();
    // Keep reminders for events that haven't ended more than 30 minutes ago
    const hydratedReminders: OrganizationEventReminder[] = [];
    for (const rem of reminders) {
      const ev = eventMap.get(rem.event_id);
      if (!ev) continue;
      if (new Date(ev.end_at).getTime() < nowMs - 30 * 60_000) continue;
      hydratedReminders.push({
        ...rem,
        event: ev,
      });
    }

    const dueReminders = hydratedReminders.filter((rem) => {
      const effectiveTrigger = rem.snoozed_until || rem.remind_at;
      return new Date(effectiveTrigger).getTime() <= nowMs;
    });

    return NextResponse.json(
      {
        success: true,
        reminders: hydratedReminders,
        dueReminders,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load reminders";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/calendar/reminders
// Dismisses or snoozes a reminder for the authenticated user
export async function PATCH(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const reminderId =
      typeof body.reminder_id === "string" ? body.reminder_id.trim() : "";
    const action = body.action as string;

    if (!reminderId || !UUID_REGEX.test(reminderId)) {
      return NextResponse.json(
        { error: "Valid reminder_id is required." },
        { status: 400 }
      );
    }

    if (action !== "dismiss" && action !== "snooze") {
      return NextResponse.json(
        { error: "action must be 'dismiss' or 'snooze'." },
        { status: 400 }
      );
    }

    const { data: existing, error: fetchError } = await ctx.db
      .from("organization_event_reminders")
      .select("*")
      .eq("id", reminderId)
      .eq("organization_id", ctx.organizationId)
      .eq("user_id", ctx.currentMember.id)
      .maybeSingle();

    if (fetchError) {
      if (isMissingTableError(fetchError)) {
        return missingTableResponse("organization_event_reminders");
      }
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: "Reminder not found." }, { status: 404 });
    }

    const now = new Date();
    const updates: Record<string, unknown> = {};

    if (action === "dismiss") {
      updates.dismissed_at = now.toISOString();
      updates.snoozed_until = null;
    } else {
      const rawMinutes = Number(body.snooze_minutes);
      const snoozeMinutes =
        Number.isFinite(rawMinutes) && rawMinutes >= 1 && rawMinutes <= 120
          ? Math.floor(rawMinutes)
          : 5;
      updates.snoozed_until = new Date(
        now.getTime() + snoozeMinutes * 60_000
      ).toISOString();
      updates.dismissed_at = null;
    }

    const { data: updated, error: updateError } = await ctx.db
      .from("organization_event_reminders")
      .update(updates)
      .eq("id", reminderId)
      .eq("organization_id", ctx.organizationId)
      .eq("user_id", ctx.currentMember.id)
      .select("*")
      .single();

    if (updateError) {
      if (isMissingTableError(updateError)) {
        return missingTableResponse("organization_event_reminders");
      }
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }

    return NextResponse.json(
      { success: true, reminder: updated },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update reminder";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
