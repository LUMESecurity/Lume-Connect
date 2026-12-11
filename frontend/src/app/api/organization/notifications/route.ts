import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { OrganizationNotification } from "@/lib/supabase/types";

async function computeChatUnreadCount(
  db: Parameters<typeof requireOrgApiContext>[0] extends never ? never : Awaited<ReturnType<typeof requireOrgApiContext>>["ctx"] extends infer C
    ? C extends { db: infer D }
      ? D
      : never
    : never,
  organizationId: string,
  memberId: string
): Promise<number> {
  try {
    const { data: memberships, error: memErr } = await db
      .from("chat_channel_members")
      .select("channel_id")
      .eq("member_id", memberId);

    if (memErr || !memberships || memberships.length === 0) {
      return 0;
    }

    const channelIds = Array.from(
      new Set(memberships.map((m: { channel_id: string }) => m.channel_id))
    );

    const [{ data: receiptsData }, { data: messagesData }] = await Promise.all([
      db
        .from("chat_read_receipts")
        .select("channel_id, last_read_at")
        .eq("member_id", memberId)
        .in("channel_id", channelIds),
      db
        .from("chat_messages")
        .select("channel_id, sender_id, deleted_at, created_at")
        .eq("organization_id", organizationId)
        .in("channel_id", channelIds)
        .is("deleted_at", null)
        .neq("sender_id", memberId)
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    const receiptByChannel = new Map<string, number>();
    for (const r of receiptsData || []) {
      if (r.last_read_at) {
        const ts = new Date(r.last_read_at).getTime();
        if (!Number.isNaN(ts)) {
          receiptByChannel.set(r.channel_id, ts);
        }
      }
    }

    let count = 0;
    for (const msg of messagesData || []) {
      if (!msg.sender_id || msg.sender_id === memberId || msg.deleted_at) {
        continue;
      }
      const msgTs = new Date(msg.created_at).getTime();
      const lastReadTs = receiptByChannel.get(msg.channel_id);
      if (lastReadTs === undefined || msgTs > lastReadTs) {
        count += 1;
      }
    }

    return count;
  } catch {
    return 0;
  }
}

// GET /api/organization/notifications
// Fetches notifications for the authenticated member, actor attribution, and unread counts
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const [
      { data: notificationsData, error: notifError },
      { count: exactUnreadCount },
      chatUnreadCount,
    ] = await Promise.all([
      ctx.db
        .from("organization_notifications")
        .select("*")
        .eq("organization_id", ctx.organizationId)
        .eq("recipient_id", ctx.currentMember.id)
        .order("created_at", { ascending: false })
        .limit(100),
      ctx.db
        .from("organization_notifications")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", ctx.organizationId)
        .eq("recipient_id", ctx.currentMember.id)
        .is("read_at", null),
      computeChatUnreadCount(ctx.db, ctx.organizationId, ctx.currentMember.id),
    ]);

    if (notifError) {
      if (isMissingTableError(notifError)) {
        return missingTableResponse("organization_notifications");
      }
      return NextResponse.json({ error: notifError.message }, { status: 500 });
    }

    const rows = (notificationsData as OrganizationNotification[]) || [];

    // Hydrate actor names & avatars from same-org members
    const actorIds = Array.from(
      new Set(
        rows
          .map((n) => n.actor_id)
          .filter((id): id is string => Boolean(id && UUID_REGEX.test(id)))
      )
    );

    const actorMap = new Map<
      string,
      { display_name?: string | null; email: string; avatar_url?: string | null }
    >();

    if (actorIds.length > 0) {
      const { data: actors } = await ctx.db
        .from("organization_members")
        .select("id, display_name, email, avatar_url")
        .eq("organization_id", ctx.organizationId)
        .in("id", actorIds);

      for (const actor of actors || []) {
        actorMap.set(actor.id, actor);
      }
    }

    const hydrated: OrganizationNotification[] = rows.map((row) => {
      const actor = row.actor_id ? actorMap.get(row.actor_id) : undefined;
      const actorName = actor
        ? actor.display_name?.trim() || actor.email.split("@")[0]
        : null;
      return {
        ...row,
        actor_name: actorName,
        actor_avatar: actor?.avatar_url || null,
      };
    });

    const unreadCount =
      typeof exactUnreadCount === "number"
        ? exactUnreadCount
        : hydrated.filter((n) => !n.read_at).length;

    return NextResponse.json(
      {
        success: true,
        notifications: hydrated,
        unreadCount,
        chatUnreadCount,
        memberId: ctx.currentMember.id,
        organizationId: ctx.organizationId,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to load notifications";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/notifications
// Marks a single notification or all unread notifications for the caller as read
export async function PATCH(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const markAll = Boolean(body.markAll);
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const readAt = new Date().toISOString();

    if (markAll) {
      const { data: updatedRows, error: updateErr } = await ctx.db
        .from("organization_notifications")
        .update({ read_at: readAt })
        .eq("organization_id", ctx.organizationId)
        .eq("recipient_id", ctx.currentMember.id)
        .is("read_at", null)
        .select("id");

      if (updateErr) {
        if (isMissingTableError(updateErr)) {
          return missingTableResponse("organization_notifications");
        }
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }

      return NextResponse.json(
        {
          success: true,
          markAll: true,
          updatedCount: updatedRows?.length || 0,
          read_at: readAt,
        },
        { status: 200 }
      );
    }

    if (!id || !UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Provide a valid notification id or set markAll: true." },
        { status: 400 }
      );
    }

    const { data: updatedRow, error: updateErr } = await ctx.db
      .from("organization_notifications")
      .update({ read_at: readAt })
      .eq("id", id)
      .eq("organization_id", ctx.organizationId)
      .eq("recipient_id", ctx.currentMember.id)
      .select("*")
      .maybeSingle();

    if (updateErr) {
      if (isMissingTableError(updateErr)) {
        return missingTableResponse("organization_notifications");
      }
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    if (!updatedRow) {
      return NextResponse.json(
        { error: "Notification not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, notification: updatedRow },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to update notification";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
