import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import { CHAT_ATTACHMENTS_BUCKET } from "@/lib/supabase/chat-server";

// PATCH /api/organization/chat/messages/[messageId] - Edit own message
export async function PATCH(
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

    const { data: existing, error: fetchErr } = await ctx.db
      .from("chat_messages")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (fetchErr) {
      if (isMissingTableError(fetchErr)) {
        return missingTableResponse("chat_messages");
      }
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: "Message not found." }, { status: 404 });
    }

    if (existing.sender_id !== ctx.currentMember.id) {
      return NextResponse.json(
        { error: "Forbidden: You can only edit your own messages." },
        { status: 403 }
      );
    }

    if (existing.deleted_at) {
      return NextResponse.json(
        { error: "Cannot edit a deleted message." },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) {
      return NextResponse.json(
        { error: "Message content cannot be empty." },
        { status: 400 }
      );
    }

    const { data: updated, error: updateErr } = await ctx.db
      .from("chat_messages")
      .update({
        content,
        edited_at: new Date().toISOString(),
      })
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .select("*")
      .single();

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: updated }, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to edit message";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// DELETE /api/organization/chat/messages/[messageId] - Soft-delete own message
export async function DELETE(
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

    const { data: existing, error: fetchErr } = await ctx.db
      .from("chat_messages")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (fetchErr) {
      if (isMissingTableError(fetchErr)) {
        return missingTableResponse("chat_messages");
      }
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: "Message not found." }, { status: 404 });
    }

    if (existing.sender_id !== ctx.currentMember.id) {
      return NextResponse.json(
        { error: "Forbidden: You can only delete your own messages." },
        { status: 403 }
      );
    }

    const { data: deletedMsg, error: delErr } = await ctx.db
      .from("chat_messages")
      .update({
        deleted_at: new Date().toISOString(),
        content: "",
        attachment_url: null,
        attachment_path: null,
        attachment_name: null,
        attachment_size: null,
        attachment_type: null,
      })
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .select("*")
      .single();

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    if (existing.attachment_path) {
      const storageClient = ctx.adminClient ?? ctx.db;
      await storageClient.storage
        .from(CHAT_ATTACHMENTS_BUCKET)
        .remove([existing.attachment_path])
        .catch(() => null);
    }

    return NextResponse.json({ success: true, message: deletedMsg }, { status: 200 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to delete message";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
