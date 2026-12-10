import { SupabaseClient } from "@supabase/supabase-js";
import { OrgApiContext, UUID_REGEX } from "./org-api";
import {
  CalendarAttendeeRsvpStatus,
  OrganizationEvent,
  OrganizationEventAttendee,
  OrganizationEventReminder,
  OrganizationMember,
} from "./types";

export const VALID_RSVP_STATUSES: CalendarAttendeeRsvpStatus[] = [
  "pending",
  "accepted",
  "declined",
  "tentative",
];

export const DEFAULT_REMINDER_MINUTES = [15];

/**
 * Checks whether the authenticated caller has organization admin privileges.
 */
export function isOrgAdminContext(ctx: OrgApiContext): boolean {
  return (
    ctx.currentMember.role === "org_admin" ||
    ctx.session.role === "org_admin" ||
    ctx.session.role === "super_admin"
  );
}

/**
 * Validates optional meeting URL, restricting to http:// or https:// schemes.
 */
export function validateMeetingUrl(raw: unknown): {
  url: string | null;
  error: string | null;
} {
  if (raw === undefined || raw === null) {
    return { url: null, error: null };
  }
  if (typeof raw !== "string") {
    return { url: null, error: "Meeting URL must be a string." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { url: null, error: null };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        url: null,
        error: "Meeting URL must start with http:// or https://.",
      };
    }
    return { url: parsed.toString(), error: null };
  } catch {
    return {
      url: null,
      error: "Please enter a valid meeting URL starting with http:// or https://.",
    };
  }
}

/**
 * Parses and validates ISO start/end timestamps, requiring end_at > start_at.
 */
export function parseEventTimeRange(
  startRaw: unknown,
  endRaw: unknown
): { startIso: string; endIso: string; error: null } | { startIso: null; endIso: null; error: string } {
  if (typeof startRaw !== "string" || typeof endRaw !== "string") {
    return {
      startIso: null,
      endIso: null,
      error: "Start time and end time are required.",
    };
  }

  const startDate = new Date(startRaw);
  const endDate = new Date(endRaw);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return {
      startIso: null,
      endIso: null,
      error: "Invalid start or end timestamp.",
    };
  }

  if (endDate.getTime() <= startDate.getTime()) {
    return {
      startIso: null,
      endIso: null,
      error: "End time must be after start time.",
    };
  }

  return {
    startIso: startDate.toISOString(),
    endIso: endDate.toISOString(),
    error: null,
  };
}

/**
 * Sanitizes an array of reminder minute offsets (0..10080).
 */
export function sanitizeReminderMinutes(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const val of raw) {
    const num = typeof val === "number" ? val : Number(val);
    if (Number.isInteger(num) && num >= 0 && num <= 10080) {
      set.add(num);
    }
  }
  return Array.from(set).sort((a, b) => a - b);
}

/**
 * Computes UTC ISO timestamp for remind_at based on start_at and minutes_before.
 */
export function computeRemindAt(startIso: string, minutesBefore: number): string {
  const startMs = new Date(startIso).getTime();
  return new Date(startMs - minutesBefore * 60_000).toISOString();
}

/**
 * Verifies that every invited user_id belongs to an active member of the same organization.
 */
export async function verifySameOrgActiveMembers(
  db: SupabaseClient,
  organizationId: string,
  rawIds: unknown
): Promise<{ memberIds: string[]; error: string | null }> {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return { memberIds: [], error: null };
  }

  const uniqueIds: string[] = [];
  for (const item of rawIds) {
    if (typeof item !== "string" || !UUID_REGEX.test(item.trim())) {
      return { memberIds: [], error: "All invited teammate IDs must be valid UUIDs." };
    }
    const clean = item.trim();
    if (!uniqueIds.includes(clean)) {
      uniqueIds.push(clean);
    }
  }

  const { data, error } = await db
    .from("organization_members")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .in("id", uniqueIds);

  if (error) {
    return { memberIds: [], error: error.message };
  }

  const validSet = new Set((data || []).map((row: { id: string }) => row.id));
  const invalid = uniqueIds.filter((id) => !validSet.has(id));
  if (invalid.length > 0) {
    return {
      memberIds: [],
      error: "One or more invited users are not active members of this organization.",
    };
  }

  return { memberIds: uniqueIds, error: null };
}

/**
 * Hydrates organization_events rows with attendees, member profiles, creator info, and caller reminders.
 */
export async function hydrateOrganizationEvents(
  db: SupabaseClient,
  organizationId: string,
  currentMemberId: string,
  eventRows: OrganizationEvent[]
): Promise<{
  events: OrganizationEvent[];
  activeMembers: OrganizationMember[];
}> {
  const [{ data: membersData }, attendeesResult, remindersResult] =
    await Promise.all([
      db
        .from("organization_members")
        .select("*")
        .eq("organization_id", organizationId)
        .eq("status", "active")
        .order("display_name", { ascending: true }),
      eventRows.length > 0
        ? db
            .from("organization_event_attendees")
            .select("*")
            .eq("organization_id", organizationId)
            .in(
              "event_id",
              eventRows.map((e) => e.id)
            )
        : Promise.resolve({ data: [] as OrganizationEventAttendee[], error: null }),
      eventRows.length > 0
        ? db
            .from("organization_event_reminders")
            .select("*")
            .eq("organization_id", organizationId)
            .eq("user_id", currentMemberId)
            .in(
              "event_id",
              eventRows.map((e) => e.id)
            )
        : Promise.resolve({ data: [] as OrganizationEventReminder[], error: null }),
    ]);

  const activeMembers = (membersData as OrganizationMember[]) || [];

  // Fetch all non-deactivated org members for historical profile lookup on attendees/creators
  const { data: allOrgMembersData } = await db
    .from("organization_members")
    .select("id, email, display_name, avatar_url, job_title, presence_status, status")
    .eq("organization_id", organizationId);

  const memberById = new Map<
    string,
    Pick<
      OrganizationMember,
      "id" | "email" | "display_name" | "avatar_url" | "job_title" | "presence_status" | "status"
    >
  >();
  for (const m of (allOrgMembersData as OrganizationMember[]) || activeMembers) {
    memberById.set(m.id, {
      id: m.id,
      email: m.email,
      display_name: m.display_name,
      avatar_url: m.avatar_url,
      job_title: m.job_title,
      presence_status: m.presence_status,
      status: m.status,
    });
  }

  const attendeesByEvent = new Map<string, OrganizationEventAttendee[]>();
  for (const row of (attendeesResult.data as OrganizationEventAttendee[]) || []) {
    const list = attendeesByEvent.get(row.event_id) || [];
    list.push({
      ...row,
      member: memberById.get(row.user_id) || null,
    });
    attendeesByEvent.set(row.event_id, list);
  }

  const remindersByEvent = new Map<string, OrganizationEventReminder[]>();
  for (const rem of (remindersResult.data as OrganizationEventReminder[]) || []) {
    const list = remindersByEvent.get(rem.event_id) || [];
    list.push(rem);
    remindersByEvent.set(rem.event_id, list);
  }

  const events: OrganizationEvent[] = eventRows.map((ev) => {
    const evAttendees = attendeesByEvent.get(ev.id) || [];
    const myAttendee = evAttendees.find((a) => a.user_id === currentMemberId);
    const evReminders = (remindersByEvent.get(ev.id) || []).sort(
      (a, b) => a.minutes_before - b.minutes_before
    );
    const creatorInfo = ev.created_by ? memberById.get(ev.created_by) : null;

    return {
      ...ev,
      attendees: evAttendees,
      my_rsvp_status: myAttendee?.rsvp_status ?? null,
      my_reminders: evReminders,
      creator: creatorInfo
        ? {
            id: creatorInfo.id,
            email: creatorInfo.email,
            display_name: creatorInfo.display_name,
            avatar_url: creatorInfo.avatar_url,
          }
        : null,
    };
  });

  return { events, activeMembers };
}
