import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  aggregateReactionsByMessage,
  RawReactionRow,
  verifyChannelMembership,
} from "@/lib/supabase/chat-server";

// POST /api/organization/chat/messages/[messageId]/reactions - Toggle emoji reaction
export async function POST(
  request: Request,
  context: { params: Promise<{ messageId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { messageId } = await context.params;
    const trimmedId = messageId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid message ID." }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const emoji = typeof body.emoji === "string" ? body.emoji.trim() : "";
    if (!emoji || emoji.length > 16) {
      return NextResponse.json(
        { error: "A valid emoji is required." },
        { status: 400 }
      );
    }

    const { data: msgRow, error: msgErr } = await ctx.db
      .from("chat_messages")
      .select("id, channel_id, organization_id, deleted_at")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (msgErr) {
      if (isMissingTableError(msgErr)) {
        return missingTableResponse("chat_messages");
      }
      return NextResponse.json({ error: msgErr.message }, { status: 500 });
    }

    if (!msgRow) {
      return NextResponse.json({ error: "Message not found." }, { status: 404 });
    }

    if (msgRow.deleted_at) {
      return NextResponse.json(
        { error: "Cannot react to a deleted message." },
        { status: 400 }
      );
    }

    const { errorResponse: accessErr } = await verifyChannelMembership(
      ctx.db,
      msgRow.channel_id,
      ctx.organizationId,
      ctx.currentMember.id
    );
    if (accessErr) return accessErr;

    const { data: existingReaction, error: checkErr } = await ctx.db
      .from("chat_message_reactions")
      .select("id")
      .eq("message_id", trimmedId)
      .eq("member_id", ctx.currentMember.id)
      .eq("emoji", emoji)
      .maybeSingle();

    if (checkErr) {
      if (isMissingTableError(checkErr)) {
        return missingTableResponse("chat_message_reactions");
      }
      return NextResponse.json({ error: checkErr.message }, { status: 500 });
    }

    let action: "added" | "removed" = "added";
    if (existingReaction) {
      const { error: delErr } = await ctx.db
        .from("chat_message_reactions")
        .delete()
        .eq("id", existingReaction.id);
      if (delErr) {
        return NextResponse.json({ error: delErr.message }, { status: 500 });
      }
      action = "removed";
    } else {
      const { error: insErr } = await ctx.db
        .from("chat_message_reactions")
        .insert({
          message_id: trimmedId,
          member_id: ctx.currentMember.id,
          emoji,
        });
      if (insErr) {
        return NextResponse.json({ error: insErr.message }, { status: 500 });
      }
    }

    const { data: allReactions } = await ctx.db
      .from("chat_message_reactions")
      .select("message_id, member_id, emoji")
      .eq("message_id", trimmedId);

    const summaryMap = aggregateReactionsByMessage(
      (allReactions as RawReactionRow[]) || [],
      ctx.currentMember.id
    );

    return NextResponse.json(
      {
        success: true,
        action,
        messageId: trimmedId,
        reactions: summaryMap[trimmedId] || [],
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to toggle reaction";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
