import { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError, UUID_REGEX } from "./org-api";
import { createSupabaseAdminClient } from "./server";
import { NotificationType } from "./types";

export interface CreateOrganizationNotificationsParams {
  db?: SupabaseClient;
  organizationId: string;
  actorId?: string | null;
  recipientIds: string[];
  type: NotificationType;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
  referenceId?: string | null;
}

/**
 * Inserts tenant-scoped notifications for verified active organization members.
 * Deduplicates recipients, suppresses self-notifications, and fails silently so
 * parent mutations (tasks, calendar, chat) are never disrupted.
 */
export async function createOrganizationNotifications({
  db,
  organizationId,
  actorId = null,
  recipientIds,
  type,
  title,
  body = null,
  linkUrl = null,
  referenceId = null,
}: CreateOrganizationNotificationsParams): Promise<void> {
  try {
    const cleanOrgId = organizationId?.trim();
    const cleanTitle = title?.trim();
    if (!cleanOrgId || !UUID_REGEX.test(cleanOrgId) || !cleanTitle) {
      return;
    }

    const cleanActorId =
      typeof actorId === "string" && UUID_REGEX.test(actorId.trim())
        ? actorId.trim()
        : null;

    const uniqueRecipients = Array.from(
      new Set(
        (recipientIds || [])
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter((id) => UUID_REGEX.test(id) && id !== cleanActorId)
      )
    );

    if (uniqueRecipients.length === 0) {
      return;
    }

    const client = db ?? createSupabaseAdminClient();
    if (!client) {
      return;
    }

    // Enforce tenant isolation and active member status
    const { data: activeMembers, error: membersErr } = await client
      .from("organization_members")
      .select("id")
      .eq("organization_id", cleanOrgId)
      .eq("status", "active")
      .in("id", uniqueRecipients);

    if (membersErr) {
      if (!isMissingTableError(membersErr)) {
        console.warn(
          "[Notifications] Failed verifying active recipients:",
          membersErr.message
        );
      }
      return;
    }

    const validIds = (activeMembers || [])
      .map((m: { id: string }) => m.id)
      .filter((id) => id !== cleanActorId);

    if (validIds.length === 0) {
      return;
    }

    const cleanReferenceId =
      typeof referenceId === "string" && UUID_REGEX.test(referenceId.trim())
        ? referenceId.trim()
        : null;

    const nowIso = new Date().toISOString();
    const payload = validIds.map((recipientId) => ({
      organization_id: cleanOrgId,
      recipient_id: recipientId,
      actor_id: cleanActorId,
      type,
      title: cleanTitle,
      body: typeof body === "string" ? body.trim() || null : null,
      link_url: typeof linkUrl === "string" ? linkUrl.trim() || null : null,
      reference_id: cleanReferenceId,
      read_at: null,
      created_at: nowIso,
    }));

    const { error: insertErr } = await client
      .from("organization_notifications")
      .insert(payload);

    if (insertErr && !isMissingTableError(insertErr)) {
      console.warn(
        "[Notifications] Failed inserting notifications:",
        insertErr.message
      );
    }
  } catch (err) {
    console.warn(
      "[Notifications] Unexpected error creating notifications:",
      err instanceof Error ? err.message : err
    );
  }
}
