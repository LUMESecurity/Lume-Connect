import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { createOrganizationNotifications } from "@/lib/supabase/notifications-server";
import {
  aggregateReactionsByMessage,
  buildChatAttachmentUrl,
  getMemberDisplayName,
  getMemberInitials,
  isMissingAttachmentColumnError,
  RawReactionRow,
  verifyChannelMembership,
} from "@/lib/supabase/chat-server";
import { ChatMessage, ChatMessageAttachment, ChatReplyPreview } from "@/lib/supabase/types";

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
        .select("id, sender_id, sender_name, content, attachment_name, deleted_at")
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
            content: parent.deleted_at
              ? "This message was deleted"
              : parent.content || (parent.attachment_name ? `📎 ${parent.attachment_name}` : ""),
            attachment_name: parent.deleted_at ? null : parent.attachment_name || null,
            deleted_at: parent.deleted_at,
          };
        }
      }

      const hasAttachment = !m.deleted_at && Boolean(m.attachment_path || m.attachment_url);

      return {
        ...m,
        content: m.deleted_at ? "" : m.content,
        attachment_url: hasAttachment
          ? m.attachment_url || (m.attachment_path ? buildChatAttachmentUrl(m.id) : null)
          : null,
        attachment_path: hasAttachment ? m.attachment_path || null : null,
        attachment_name: hasAttachment ? m.attachment_name || null : null,
        attachment_size: hasAttachment ? m.attachment_size ?? null : null,
        attachment_type: hasAttachment ? m.attachment_type || null : null,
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

    let attachment: ChatMessageAttachment | null = null;
    if (body.attachment && typeof body.attachment === "object") {
      const rawAtt = body.attachment as Record<string, unknown>;
      const attPath =
        typeof rawAtt.attachment_path === "string" ? rawAtt.attachment_path.trim() : "";
      const attName =
        typeof rawAtt.attachment_name === "string" ? rawAtt.attachment_name.trim() : "";
      const attSize =
        typeof rawAtt.attachment_size === "number" && Number.isFinite(rawAtt.attachment_size)
          ? rawAtt.attachment_size
          : null;
      const attType =
        typeof rawAtt.attachment_type === "string" && rawAtt.attachment_type.trim()
          ? rawAtt.attachment_type.trim()
          : "application/octet-stream";

      const expectedPrefix = `${ctx.organizationId}/${trimmedId}/`;
      if (!attPath || !attPath.startsWith(expectedPrefix) || !attName) {
        return NextResponse.json(
          { error: "Invalid attachment metadata for this channel." },
          { status: 400 }
        );
      }

      attachment = {
        attachment_path: attPath,
        attachment_name: attName.slice(0, 255),
        attachment_size: attSize,
        attachment_type: attType,
      };
    }

    if (!content && !attachment) {
      return NextResponse.json(
        { error: "Message content or an attachment is required." },
        { status: 400 }
      );
    }

    let replyPreview: ChatReplyPreview | null = null;
    if (replyToId) {
      const { data: parentMsg } = await ctx.db
        .from("chat_messages")
        .select("id, sender_id, sender_name, content, attachment_name, deleted_at")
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
        content: parentMsg.deleted_at
          ? "This message was deleted"
          : parentMsg.content || (parentMsg.attachment_name ? `📎 ${parentMsg.attachment_name}` : ""),
        attachment_name: parentMsg.deleted_at ? null : parentMsg.attachment_name || null,
        deleted_at: parentMsg.deleted_at,
      };
    }

    const senderName = getMemberDisplayName(ctx.currentMember);
    const senderAvatar =
      ctx.currentMember.avatar_url || getMemberInitials(senderName);
    const now = new Date().toISOString();
    const messageId = crypto.randomUUID();

    const insertPayload: Record<string, unknown> = {
      id: messageId,
      channel_id: trimmedId,
      organization_id: ctx.organizationId,
      sender_id: ctx.currentMember.id,
      sender_name: senderName,
      sender_avatar: senderAvatar,
      content,
      reply_to_id: replyToId,
      created_at: now,
    };

    if (attachment) {
      insertPayload.attachment_url = buildChatAttachmentUrl(messageId);
      insertPayload.attachment_path = attachment.attachment_path;
      insertPayload.attachment_name = attachment.attachment_name;
      insertPayload.attachment_size = attachment.attachment_size;
      insertPayload.attachment_type = attachment.attachment_type;
    }

    const { data: insertedMsg, error: insertErr } = await ctx.db
      .from("chat_messages")
      .insert(insertPayload)
      .select("*")
      .single();

    if (insertErr) {
      if (isMissingTableError(insertErr)) {
        return missingTableResponse("chat_messages");
      }
      if (isMissingAttachmentColumnError(insertErr)) {
        return NextResponse.json(
          {
            error:
              "Chat attachment columns are not initialized yet. Run the latest supabase/schema.sql in your Supabase SQL Editor.",
            tableMissing: true,
          },
          { status: 503 }
        );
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

    // Dispatch @mention and new-message notifications to active channel recipients
    try {
      const [{ data: channelMembersData }, { data: orgMembersData }] =
        await Promise.all([
          ctx.db
            .from("chat_channel_members")
            .select("member_id")
            .eq("channel_id", trimmedId),
          ctx.db
            .from("organization_members")
            .select("id, display_name, email, status")
            .eq("organization_id", ctx.organizationId)
            .eq("status", "active"),
        ]);

      const activeOrgMembers = (orgMembersData || []) as Array<{
        id: string;
        display_name?: string | null;
        email: string;
        status: string;
      }>;
      const activeById = new Map(activeOrgMembers.map((m) => [m.id, m]));

      const recipientMembers = ((channelMembersData || []) as Array<{ member_id: string }>)
        .map((row) => activeById.get(row.member_id))
        .filter(
          (m): m is NonNullable<typeof m> =>
            Boolean(m && m.id !== ctx.currentMember.id)
        );

      if (recipientMembers.length > 0) {
        const escapeRegex = (val: string) =>
          val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        const matchesMention = (
          text: string,
          member: { display_name?: string | null; email: string }
        ): boolean => {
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
              `(?:^|[\\s(])@${escapeRegex(candidate)}(?=$|[\\s.,!?;:)'"\\]])`,
              "i"
            );
            if (pattern.test(text)) {
              return true;
            }
          }
          return false;
        };

        const mentionedIds: string[] = [];
        const regularIds: string[] = [];

        for (const member of recipientMembers) {
          if (matchesMention(content, member)) {
            mentionedIds.push(member.id);
          } else {
            regularIds.push(member.id);
          }
        }

        const isDirect = channel.type === "direct";
        const channelLabel = channel.name?.trim() || "channel";
        const rawPreviewText =
          content ||
          (attachment?.attachment_name ? `📎 Sent file: ${attachment.attachment_name}` : "");
        const preview =
          rawPreviewText.length > 160
            ? `${rawPreviewText.slice(0, 157)}...`
            : rawPreviewText;
        const linkUrl = `/organization/chat?channelId=${trimmedId}`;

        await Promise.all([
          mentionedIds.length > 0
            ? createOrganizationNotifications({
                db: ctx.db,
                organizationId: ctx.organizationId,
                actorId: ctx.currentMember.id,
                recipientIds: mentionedIds,
                type: "mention",
                title: isDirect
                  ? `${senderName} mentioned you in a direct message`
                  : `${senderName} mentioned you in #${channelLabel}`,
                body: preview,
                linkUrl,
                referenceId: insertedMsg.id,
              })
            : Promise.resolve(),
          regularIds.length > 0
            ? createOrganizationNotifications({
                db: ctx.db,
                organizationId: ctx.organizationId,
                actorId: ctx.currentMember.id,
                recipientIds: regularIds,
                type: "message",
                title: isDirect
                  ? `New message from ${senderName}`
                  : `${senderName} in #${channelLabel}`,
                body: preview,
                linkUrl,
                referenceId: insertedMsg.id,
              })
            : Promise.resolve(),
        ]);
      }
    } catch (notifErr) {
      console.warn(
        "[Chat POST] Non-blocking notification error:",
        notifErr instanceof Error ? notifErr.message : notifErr
      );
    }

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
