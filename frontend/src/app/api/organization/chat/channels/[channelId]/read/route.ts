import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { verifyChannelMembership } from "@/lib/supabase/chat-server";

// POST /api/organization/chat/channels/[channelId]/read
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

    const { errorResponse: accessErr } = await verifyChannelMembership(
      ctx.db,
      trimmedId,
      ctx.organizationId,
      ctx.currentMember.id
    );
    if (accessErr) return accessErr;

    const body = await request.json().catch(() => ({}));
    const lastReadMessageId =
      typeof body.lastReadMessageId === "string" &&
      UUID_REGEX.test(body.lastReadMessageId.trim())
        ? body.lastReadMessageId.trim()
        : null;

    const now = new Date().toISOString();
    const { data: receipt, error: upsertErr } = await ctx.db
      .from("chat_read_receipts")
      .upsert(
        {
          channel_id: trimmedId,
          member_id: ctx.currentMember.id,
          last_read_message_id: lastReadMessageId,
          last_read_at: now,
        },
        { onConflict: "channel_id,member_id" }
      )
      .select("*")
      .single();

    if (upsertErr) {
      if (isMissingTableError(upsertErr)) {
        return missingTableResponse("chat_read_receipts");
      }
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, receipt }, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update read receipt";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
