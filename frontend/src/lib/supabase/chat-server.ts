import { NextResponse } from "next/server";
import { SupabaseClient } from "@supabase/supabase-js";
import {
  ChatChannel,
  ChatReactionSummary,
  PresenceStatus,
} from "./types";
import {
  isMissingTableError,
  missingTableResponse,
  OrgApiContext,
  UUID_REGEX,
} from "./org-api";

export function isOrgAdmin(ctx: OrgApiContext): boolean {
  return (
    ctx.currentMember.role === "org_admin" ||
    ctx.session.role === "org_admin" ||
    ctx.session.role === "super_admin"
  );
}

/**
 * Filters a list of candidate UUIDs down to active members belonging to `organizationId`.
 */
export async function filterActiveOrgMemberIds(
  db: SupabaseClient,
  organizationId: string,
  candidateIds: unknown[]
): Promise<string[]> {
  const cleanIds = Array.from(
    new Set(
      (candidateIds || [])
        .filter((id): id is string => typeof id === "string")
        .map((id) => id.trim())
        .filter((id) => UUID_REGEX.test(id))
    )
  );
  if (cleanIds.length === 0) return [];

  const { data } = await db
    .from("organization_members")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .in("id", cleanIds);

  return (data || []).map((row: { id: string }) => row.id);
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function memberMatchesMentionText(
  text: string,
  member: { display_name?: string | null; email: string }
): boolean {
  const candidates = new Set<string>();
  const fullName = member.display_name?.trim();
  if (fullName) {
    candidates.add(fullName);
    const firstName = fullName.split(/\s+/)[0];
    if (firstName && firstName.length >= 2) {
      candidates.add(firstName);
    }
  }
  const emailPrefix = member.email?.split("@")[0]?.trim();
  if (emailPrefix && emailPrefix.length >= 2) {
    candidates.add(emailPrefix);
  }

  for (const candidate of candidates) {
    const pattern = new RegExp(
      `(?:^|[\\s(])@${escapeRegExp(candidate)}(?=$|[\\s.,!?;:)'"\\]])`,
      "i"
    );
    if (pattern.test(text)) {
      return true;
    }
  }
  return false;
}

/**
 * Validates explicit mention IDs and extracts text @mentions strictly from active
 * channel members in the same organization (excluding the sender).
 */
export function resolveChannelMentions(
  content: string,
  explicitMentionIds: unknown,
  activeChannelMembers: Array<{
    id: string;
    display_name?: string | null;
    email: string;
  }>,
  senderMemberId: string
): string[] {
  const eligible = activeChannelMembers.filter((m) => m.id !== senderMemberId);
  const eligibleMap = new Map(eligible.map((m) => [m.id, m]));
  const result = new Set<string>();

  if (Array.isArray(explicitMentionIds)) {
    for (const rawId of explicitMentionIds) {
      if (typeof rawId === "string") {
        const cleanId = rawId.trim();
        if (UUID_REGEX.test(cleanId) && eligibleMap.has(cleanId)) {
          const member = eligibleMap.get(cleanId)!;
          if (memberMatchesMentionText(content, member)) {
            result.add(cleanId);
          }
        }
      }
    }
  }

  for (const member of eligible) {
    if (memberMatchesMentionText(content, member)) {
      result.add(member.id);
    }
  }

  return Array.from(result);
}

export function mapPresenceToOnlineStatus(
  presenceStatus?: string | null
): "online" | "away" | "offline" {
  if (presenceStatus === "available") return "online";
  if (presenceStatus === "busy" || presenceStatus === "in_meeting") return "away";
  return "offline";
}

export async function verifyChannelMembership(
  db: SupabaseClient,
  channelId: string,
  organizationId: string,
  memberId: string
): Promise<{ channel: ChatChannel | null; errorResponse: NextResponse | null }> {
  const { data: channel, error: chErr } = await db
    .from("chat_channels")
    .select("*")
    .eq("id", channelId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (chErr) {
    if (isMissingTableError(chErr)) {
      return { channel: null, errorResponse: missingTableResponse("chat_channels") };
    }
    return {
      channel: null,
      errorResponse: NextResponse.json({ error: chErr.message }, { status: 500 }),
    };
  }

  if (!channel) {
    return {
      channel: null,
      errorResponse: NextResponse.json({ error: "Channel not found." }, { status: 404 }),
    };
  }

  const { data: membership, error: memErr } = await db
    .from("chat_channel_members")
    .select("id")
    .eq("channel_id", channelId)
    .eq("member_id", memberId)
    .maybeSingle();

  if (memErr) {
    if (isMissingTableError(memErr)) {
      return {
        channel: null,
        errorResponse: missingTableResponse("chat_channel_members"),
      };
    }
    return {
      channel: null,
      errorResponse: NextResponse.json({ error: memErr.message }, { status: 500 }),
    };
  }

  if (!membership) {
    return {
      channel: null,
      errorResponse: NextResponse.json(
        { error: "Forbidden: You are not a member of this channel." },
        { status: 403 }
      ),
    };
  }

  return { channel: channel as ChatChannel, errorResponse: null };
}

export interface RawReactionRow {
  message_id: string;
  member_id: string;
  emoji: string;
}

export function aggregateReactionsByMessage(
  rows: RawReactionRow[],
  currentMemberId: string
): Record<string, ChatReactionSummary[]> {
  const byMessage: Record<string, Map<string, Set<string>>> = {};

  for (const row of rows) {
    if (!byMessage[row.message_id]) {
      byMessage[row.message_id] = new Map<string, Set<string>>();
    }
    const emojiMap = byMessage[row.message_id];
    if (!emojiMap.has(row.emoji)) {
      emojiMap.set(row.emoji, new Set<string>());
    }
    emojiMap.get(row.emoji)!.add(row.member_id);
  }

  const result: Record<string, ChatReactionSummary[]> = {};
  for (const [msgId, emojiMap] of Object.entries(byMessage)) {
    const list: ChatReactionSummary[] = [];
    for (const [emoji, memberSet] of emojiMap.entries()) {
      const memberIds = Array.from(memberSet);
      list.push({
        emoji,
        count: memberIds.length,
        member_ids: memberIds,
        reacted_by_me: memberSet.has(currentMemberId),
      });
    }
    result[msgId] = list;
  }

  return result;
}

export function getMemberDisplayName(member: {
  display_name?: string | null;
  email: string;
}): string {
  return member.display_name?.trim() || member.email.split("@")[0] || "Team Member";
}

export function getMemberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "TM";
}

export function presenceFromStatus(
  status?: PresenceStatus | string | null
): "online" | "away" | "offline" {
  return mapPresenceToOnlineStatus(status);
}

export const CHAT_ATTACHMENTS_BUCKET = "chat-attachments";
export const MAX_CHAT_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25MB

export function sanitizeChatFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() || "attachment";
  const cleaned = base
    .trim()
    .replace(/[^\w.\-()\s]/g, "_")
    .replace(/\s+/g, "_");
  return cleaned.slice(0, 120) || "attachment";
}

export function buildChatAttachmentUrl(messageId: string): string {
  return `/api/organization/chat/attachments/${messageId}`;
}

export function isMissingAttachmentColumnError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    (error.code === "42703" || error.code === "PGRST204" || msg.includes("column")) &&
    msg.includes("attachment_")
  );
}
