import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireOrgApiContext, UUID_REGEX } from "@/lib/supabase/org-api";
import {
  CHAT_ATTACHMENTS_BUCKET,
  MAX_CHAT_ATTACHMENT_BYTES,
  sanitizeChatFilename,
  verifyChannelMembership,
} from "@/lib/supabase/chat-server";

// POST /api/organization/chat/attachments
// Uploads a file attachment to Supabase Storage (chat-attachments bucket) for a channel/DM
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgApiContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Expected multipart/form-data payload." },
        { status: 400 }
      );
    }

    const channelIdRaw = formData.get("channelId");
    const channelId =
      typeof channelIdRaw === "string" ? channelIdRaw.trim() : "";

    if (!channelId || !UUID_REGEX.test(channelId)) {
      return NextResponse.json(
        { error: "A valid channelId is required." },
        { status: 400 }
      );
    }

    const { channel, errorResponse: accessErr } = await verifyChannelMembership(
      ctx.db,
      channelId,
      ctx.organizationId,
      ctx.currentMember.id
    );
    if (accessErr || !channel) return accessErr!;

    const fileEntry = formData.get("file");
    if (!fileEntry || !(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: "Please attach a valid file." },
        { status: 400 }
      );
    }

    if (fileEntry.size <= 0) {
      return NextResponse.json(
        { error: "Cannot upload an empty file." },
        { status: 400 }
      );
    }

    if (fileEntry.size > MAX_CHAT_ATTACHMENT_BYTES) {
      return NextResponse.json(
        { error: "File exceeds the 25MB attachment limit." },
        { status: 400 }
      );
    }

    const originalName = fileEntry.name?.trim() || "attachment";
    const safeName = sanitizeChatFilename(originalName);
    const mimeType =
      fileEntry.type?.trim() || "application/octet-stream";
    const storagePath = `${ctx.organizationId}/${channelId}/${crypto.randomUUID()}-${safeName}`;

    const storageClient = ctx.adminClient ?? ctx.db;
    const buffer = Buffer.from(await fileEntry.arrayBuffer());

    let { error: uploadErr } = await storageClient.storage
      .from(CHAT_ATTACHMENTS_BUCKET)
      .upload(storagePath, buffer, {
        contentType: mimeType,
        upsert: false,
      });

    // Auto-create private bucket on first upload if it does not exist yet
    if (
      uploadErr &&
      ctx.adminClient &&
      uploadErr.message?.toLowerCase().includes("not found")
    ) {
      const { error: bucketErr } = await ctx.adminClient.storage.createBucket(
        CHAT_ATTACHMENTS_BUCKET,
        {
          public: false,
          fileSizeLimit: MAX_CHAT_ATTACHMENT_BYTES,
        }
      );
      if (!bucketErr || bucketErr.message?.toLowerCase().includes("already exists")) {
        const retry = await ctx.adminClient.storage
          .from(CHAT_ATTACHMENTS_BUCKET)
          .upload(storagePath, buffer, {
            contentType: mimeType,
            upsert: false,
          });
        uploadErr = retry.error;
      }
    }

    if (uploadErr) {
      return NextResponse.json(
        { error: `Failed to upload file: ${uploadErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        attachment: {
          attachment_path: storagePath,
          attachment_name: originalName.slice(0, 255),
          attachment_size: fileEntry.size,
          attachment_type: mimeType,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to upload attachment.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
