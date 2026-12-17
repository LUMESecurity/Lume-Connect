import { NextResponse } from "next/server";
import {
  isMissingTableError,
  missingTableResponse,
  requireOrgApiContext,
  UUID_REGEX,
} from "@/lib/supabase/org-api";
import {
  CHAT_ATTACHMENTS_BUCKET,
  verifyChannelMembership,
} from "@/lib/supabase/chat-server";

function buildContentDisposition(
  dispositionType: "inline" | "attachment",
  filename: string
): string {
  const fallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(filename);
  return `${dispositionType}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

// GET /api/organization/chat/attachments/[messageId]
// Streams an attachment for preview (inline) or download (?download=1) after verifying org & channel membership
export async function GET(
  request: Request,
  context: { params: Promise<{ messageId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { messageId } = await context.params;
    const trimmedId = messageId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json(
        { error: "Invalid message ID." },
        { status: 400 }
      );
    }

    const { data: msgRow, error: msgErr } = await ctx.db
      .from("chat_messages")
      .select(
        "id, channel_id, organization_id, attachment_path, attachment_name, attachment_size, attachment_type, deleted_at"
      )
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (msgErr) {
      if (isMissingTableError(msgErr)) {
        return missingTableResponse("chat_messages");
      }
      return NextResponse.json({ error: msgErr.message }, { status: 500 });
    }

    if (!msgRow || msgRow.deleted_at || !msgRow.attachment_path) {
      return NextResponse.json(
        { error: "Attachment not found." },
        { status: 404 }
      );
    }

    const { channel, errorResponse: accessErr } = await verifyChannelMembership(
      ctx.db,
      msgRow.channel_id,
      ctx.organizationId,
      ctx.currentMember.id
    );
    if (accessErr || !channel) return accessErr!;

    const storageClient = ctx.adminClient ?? ctx.db;
    const { data: fileBlob, error: downloadErr } = await storageClient.storage
      .from(CHAT_ATTACHMENTS_BUCKET)
      .download(msgRow.attachment_path);

    if (downloadErr || !fileBlob) {
      return NextResponse.json(
        {
          error:
            downloadErr?.message || "Unable to retrieve attachment from storage.",
        },
        { status: 404 }
      );
    }

    const url = new URL(request.url);
    const forceDownload =
      url.searchParams.get("download") === "1" ||
      url.searchParams.get("download") === "true";

    const arrayBuffer = await fileBlob.arrayBuffer();
    const filename = msgRow.attachment_name || "attachment";
    const contentType = msgRow.attachment_type || "application/octet-stream";

    return new NextResponse(new Uint8Array(arrayBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": buildContentDisposition(
          forceDownload ? "attachment" : "inline",
          filename
        ),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to load attachment.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
