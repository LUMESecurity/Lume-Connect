import crypto from "crypto";
import { SupabaseClient } from "@supabase/supabase-js";
import { buildJitsiMeetingUrl } from "@/lib/meet-utils";
import {
  OrganizationMeeting,
  OrganizationMeetingParticipant,
  OrganizationMember,
} from "./types";

/**
 * Generates an org-scoped, unguessable Jitsi room name prefixed with a deterministic
 * organization hash and a cryptographic random nonce.
 */
export function generateOrgScopedRoomName(
  organizationId: string,
  title?: string
): string {
  const orgHash = crypto
    .createHash("sha256")
    .update(organizationId)
    .digest("hex")
    .slice(0, 10);
  const nonce = crypto.randomBytes(5).toString("hex");
  const slug = (title || "meet")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 18);

  return `lume-org-${orgHash}-${slug || "meet"}-${nonce}`;
}

export function buildOrgMeetingUrls(organizationId: string, title?: string) {
  const roomName = generateOrgScopedRoomName(organizationId, title);
  return {
    roomName,
    meetingUrl: buildJitsiMeetingUrl(roomName),
  };
}

export async function hydrateMeetings(
  db: SupabaseClient,
  organizationId: string,
  rawMeetings: OrganizationMeeting[]
): Promise<OrganizationMeeting[]> {
  if (rawMeetings.length === 0) return [];

  const meetingIds = rawMeetings.map((m) => m.id);
  const [{ data: participantsData }, { data: membersData }] = await Promise.all([
    db
      .from("organization_meeting_participants")
      .select("*")
      .eq("organization_id", organizationId)
      .in("meeting_id", meetingIds)
      .order("joined_at", { ascending: true }),
    db
      .from("organization_members")
      .select("id, email, display_name, avatar_url, job_title, presence_status, status")
      .eq("organization_id", organizationId),
  ]);

  const memberMap = new Map<
    string,
    Pick<
      OrganizationMember,
      "id" | "email" | "display_name" | "avatar_url" | "job_title" | "presence_status" | "status"
    >
  >();
  for (const m of membersData || []) {
    memberMap.set(m.id, m as OrganizationMember);
  }

  const participantsByMeeting = new Map<string, OrganizationMeetingParticipant[]>();
  for (const row of (participantsData as OrganizationMeetingParticipant[]) || []) {
    const list = participantsByMeeting.get(row.meeting_id) || [];
    list.push({
      ...row,
      member: memberMap.get(row.member_id) || null,
    });
    participantsByMeeting.set(row.meeting_id, list);
  }

  return rawMeetings.map((meeting) => {
    const participants = participantsByMeeting.get(meeting.id) || [];
    const activeCount = participants.filter((p) => !p.left_at).length;
    const creatorMember = meeting.created_by ? memberMap.get(meeting.created_by) : null;

    return {
      ...meeting,
      participants,
      active_participant_count: activeCount,
      creator: creatorMember
        ? {
            id: creatorMember.id,
            email: creatorMember.email,
            display_name: creatorMember.display_name,
            avatar_url: creatorMember.avatar_url,
          }
        : null,
    };
  });
}

export async function performLeaveMeeting(
  db: SupabaseClient,
  organizationId: string,
  meeting: OrganizationMeeting,
  member: OrganizationMember
): Promise<OrganizationMeeting> {
  const nowIso = new Date().toISOString();

  await db
    .from("organization_meeting_participants")
    .update({
      left_at: nowIso,
      is_screen_sharing: false,
    })
    .eq("meeting_id", meeting.id)
    .eq("organization_id", organizationId)
    .eq("member_id", member.id);

  // Restore user_presence back to available if user_id is linked
  if (member.user_id) {
    await db
      .from("user_presence")
      .update({
        presence_status: "available",
        last_seen_at: nowIso,
      })
      .eq("organization_id", organizationId)
      .eq("user_id", member.user_id)
      .then(() => null);
  }

  // If instant call has zero active participants left, close it cleanly
  const { data: activeRows } = await db
    .from("organization_meeting_participants")
    .select("id")
    .eq("meeting_id", meeting.id)
    .eq("organization_id", organizationId)
    .is("left_at", null);

  let updatedMeeting = meeting;
  if (meeting.meeting_type === "instant" && (!activeRows || activeRows.length === 0)) {
    const { data: endedRow } = await db
      .from("organization_meetings")
      .update({
        status: "ended",
        ended_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", meeting.id)
      .eq("organization_id", organizationId)
      .select("*")
      .maybeSingle();

    if (endedRow) {
      updatedMeeting = endedRow as OrganizationMeeting;
    }
  }

  const hydrated = await hydrateMeetings(db, organizationId, [updatedMeeting]);
  return hydrated[0] || updatedMeeting;
}
