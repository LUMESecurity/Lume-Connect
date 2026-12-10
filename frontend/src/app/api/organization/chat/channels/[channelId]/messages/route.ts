import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  aggregateReactionsByMessage,
  getMemberDisplayName,
  getMemberInitials,
  RawReactionRow,
  verifyChannelMembership,
} from "@/lib/supabase/chat-server";
import { ChatMessage, ChatReplyPreview } from "@/lib/supabase/types";

// GET /api/organization/chat/channels/[channelId]/messages
export async function GET(
  request: Request,
  context: { params: Promise<{ channelId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { channelId } = await context.params;
    const trimmedId = channelId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid channel ID." }, { status: 400 });
    }

    const { channel, errorResponse: accessErr } = await verifyChannelMembership(
      ctx.db,
      trimmedId,
      ctx.organizationId,
      ctx.currentMember.id
    );
    if (accessErr || !channel) return accessErr!;

    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") || "200");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(limitParam, 1), 500)
      : 200;

    const { data: rawMessages, error: msgErr } = await ctx.db
      .from("chat_messages")
      .select("*")
      .eq("channel_id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .order("created_at", { ascending: true })
      .limit(limit);

    if (msgErr) {
      if (isMissingTableError(msgErr)) {
        return missingTableResponse("chat_messages");
      }
      return NextResponse.json({ error: msgErr.message }, { status: 500 });
    }

    const messagesList = (rawMessages as ChatMessage[]) || [];
    const messageIds = messagesList.map((m) => m.id);
    const messageMap = new Map(messagesList.map((m) => [m.id, m]));

    // Resolve any reply_to parents not in the fetched slice
    const missingReplyIds = Array.from(
      new Set(
        messagesList
          .map((m) => m.reply_to_id)
          .filter((id): id is string => Boolean(id && !messageMap.has(id)))
      )
    );

    if (missingReplyIds.length > 0) {
      const { data: parentRows } = await ctx.db
        .from("chat_messages")
        .select("id, sender_id, sender_name, content, deleted_at")
        .in("id", missingReplyIds)
        .eq("channel_id", trimmedId);

      for (const p of parentRows || []) {
        messageMap.set(p.id, p as ChatMessage);
      }
    }

    let reactionRows: RawReactionRow[] = [];
    if (messageIds.length > 0) {
      const { data: rData } = await ctx.db
        .from("chat_message_reactions")
        .select("message_id, member_id, emoji")
        .in("message_id", messageIds);
      reactionRows = (rData as RawReactionRow[]) || [];
    }

    const reactionsByMsg = aggregateReactionsByMessage(
      reactionRows,
      ctx.currentMember.id
    );

    const { data: readReceipts } = await ctx.db
      .from("chat_read_receipts")
      .select("*")
      .eq("channel_id", trimmedId);

    const enrichedMessages: ChatMessage[] = messagesList.map((m) => {
      let replyPreview: ChatReplyPreview | null = null;
      if (m.reply_to_id) {
        const parent = messageMap.get(m.reply_to_id);
        if (parent) {
          replyPreview = {
            id: parent.id,
            sender_id: parent.sender_id,
            sender_name: parent.sender_name,
            content: parent.deleted_at ? "This message was deleted" : parent.content,
            deleted_at: parent.deleted_at,
          };
        }
      }

      return {
        ...m,
        content: m.deleted_at ? "" : m.content,
        reply_to: replyPreview,
        reactions: reactionsByMsg[m.id] || [],
      };
    });

    return NextResponse.json(
      {
        success: true,
        channel,
        messages: enrichedMessages,
        readReceipts: readReceipts || [],
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load messages";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/chat/channels/[channelId]/messages
export async function POST(
  request: Request,
  context: { params: Promise<{ channelId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { channelId } = await context.params;
    const trimmedId = channelId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid channel ID." }, { status: 400 });
    }

    const { channel, errorResponse: accessErr } = await verifyChannelMembership(
      ctx.db,
      trimmedId,
      ctx.organizationId,
      ctx.currentMember.id
    );
    if (accessErr || !channel) return accessErr!;

    const body = await request.json().catch(() => ({}));
    const content = typeof body.content === "string" ? body.content.trim() : "";
    const replyToId =
      typeof body.replyToId === "string" && UUID_REGEX.test(body.replyToId.trim())
        ? body.replyToId.trim()
        : null;

    if (!content) {
      return NextResponse.json(
        { error: "Message content cannot be empty." },
        { status: 400 }
      );
    }

    let replyPreview: ChatReplyPreview | null = null;
    if (replyToId) {
      const { data: parentMsg } = await ctx.db
        .from("chat_messages")
        .select("id, sender_id, sender_name, content, deleted_at")
        .eq("id", replyToId)
        .eq("channel_id", trimmedId)
        .eq("organization_id", ctx.organizationId)
        .maybeSingle();

      if (!parentMsg) {
        return NextResponse.json(
          { error: "Replied message not found in this channel." },
          { status: 404 }
        );
      }

      replyPreview = {
        id: parentMsg.id,
        sender_id: parentMsg.sender_id,
        sender_name: parentMsg.sender_name,
        content: parentMsg.deleted_at ? "This message was deleted" : parentMsg.content,
        deleted_at: parentMsg.deleted_at,
      };
    }

    const senderName = getMemberDisplayName(ctx.currentMember);
    const senderAvatar =
      ctx.currentMember.avatar_url || getMemberInitials(senderName);
    const now = new Date().toISOString();

    const { data: insertedMsg, error: insertErr } = await ctx.db
      .from("chat_messages")
      .insert({
        channel_id: trimmedId,
        organization_id: ctx.organizationId,
        sender_id: ctx.currentMember.id,
        sender_name: senderName,
        sender_avatar: senderAvatar,
        content,
        reply_to_id: replyToId,
        created_at: now,
      })
      .select("*")
      .single();

    if (insertErr) {
      if (isMissingTableError(insertErr)) {
        return missingTableResponse("chat_messages");
      }
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    // Update channel updated_at & sender read receipt
    await Promise.all([
      ctx.db
        .from("chat_channels")
        .update({ updated_at: now })
        .eq("id", trimmedId),
      ctx.db.from("chat_read_receipts").upsert(
        {
          channel_id: trimmedId,
          member_id: ctx.currentMember.id,
          last_read_message_id: insertedMsg.id,
          last_read_at: insertedMsg.created_at,
        },
        { onConflict: "channel_id,member_id" }
      ),
    ]);

    return NextResponse.json(
      {
        success: true,
        message: {
          ...insertedMsg,
          reply_to: replyPreview,
          reactions: [],
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to send message";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
