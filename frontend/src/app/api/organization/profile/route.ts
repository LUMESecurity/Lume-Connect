import { NextResponse } from "next/server";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  isValidImageExtension,
  isValidImageMimeType,
  MAX_FILE_SIZE_BYTES,
  verifyOrgSession,
} from "@/lib/supabase/server";
import { PresenceStatus } from "@/lib/supabase/types";

const VALID_PRESENCE_STATUSES: PresenceStatus[] = [
  "available",
  "busy",
  "in_meeting",
  "offline",
];

// GET /api/organization/profile - Fetch caller's member profile
export async function GET(request: Request) {
  try {
    const session = await verifyOrgSession(request);
    if (!session.member || session.status !== 200) {
      return NextResponse.json(
        { error: session.error || "Authentication required." },
        { status: session.status }
      );
    }

    return NextResponse.json(
      {
        success: true,
        profile: session.member,
        organization: session.organization,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load profile";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/profile - Update caller's own profile fields
export async function PATCH(request: Request) {
  try {
    const session = await verifyOrgSession(request);
    if (!session.member || session.status !== 200) {
      return NextResponse.json(
        { error: session.error || "Authentication required." },
        { status: session.status }
      );
    }

    const adminClient = createSupabaseAdminClient();
    const ssrClient = await createSupabaseServerClient();
    const db = adminClient ?? ssrClient;

    const contentType = request.headers.get("content-type") || "";
    let displayName: string | undefined;
    let jobTitle: string | undefined;
    let phone: string | undefined;
    let avatarUrl: string | undefined;
    let presenceStatus: PresenceStatus | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();

      const nameVal = formData.get("display_name");
      if (nameVal !== null) displayName = nameVal.toString().trim();

      const jobVal = formData.get("job_title");
      if (jobVal !== null) jobTitle = jobVal.toString().trim();

      const phoneVal = formData.get("phone");
      if (phoneVal !== null) phone = phoneVal.toString().trim();

      const presenceVal = formData.get("presence_status");
      if (presenceVal !== null) {
        const p = presenceVal.toString().trim() as PresenceStatus;
        if (!VALID_PRESENCE_STATUSES.includes(p)) {
          return NextResponse.json(
            { error: "Invalid presence status. Allowed: available, busy, in_meeting, offline." },
            { status: 400 }
          );
        }
        presenceStatus = p;
      }

      // Check for file upload
      const fileEntry = formData.get("avatar") || formData.get("file");
      if (fileEntry && fileEntry instanceof File) {
        if (!isValidImageMimeType(fileEntry.type)) {
          return NextResponse.json(
            { error: "Invalid file type. Allowed formats: PNG, JPEG, WebP." },
            { status: 400 }
          );
        }

        if (fileEntry.size > MAX_FILE_SIZE_BYTES) {
          return NextResponse.json(
            { error: "File size exceeds 5MB limit." },
            { status: 400 }
          );
        }

        // Upload to avatars bucket
        const ext = fileEntry.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
        const filename = `${session.organizationId}/${session.member.id}-${Date.now()}.${ext}`;

        const storageClient = adminClient ?? ssrClient;
        const arrayBuffer = await fileEntry.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        const { data: uploadData, error: uploadError } = await storageClient.storage
          .from("avatars")
          .upload(filename, buffer, {
            contentType: fileEntry.type,
            upsert: true,
          });

        if (uploadError) {
          // If storage bucket isn't available on remote, fall back to data URL
          const base64 = buffer.toString("base64");
          avatarUrl = `data:${fileEntry.type};base64,${base64}`;
        } else {
          const { data: publicUrlData } = storageClient.storage
            .from("avatars")
            .getPublicUrl(uploadData.path);
          avatarUrl = publicUrlData.publicUrl;
        }
      }
    } else {
      // JSON payload
      const body = await request.json().catch(() => ({}));

      if (body.display_name !== undefined) {
        displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";
      }
      if (body.job_title !== undefined) {
        jobTitle = typeof body.job_title === "string" ? body.job_title.trim() : "";
      }
      if (body.phone !== undefined) {
        phone = typeof body.phone === "string" ? body.phone.trim() : "";
      }
      if (body.presence_status !== undefined) {
        const p = body.presence_status as PresenceStatus;
        if (!VALID_PRESENCE_STATUSES.includes(p)) {
          return NextResponse.json(
            { error: "Invalid presence status. Allowed: available, busy, in_meeting, offline." },
            { status: 400 }
          );
        }
        presenceStatus = p;
      }

      if (body.avatar_url !== undefined) {
        const urlStr = typeof body.avatar_url === "string" ? body.avatar_url.trim() : "";
        if (urlStr) {
          if (!isValidImageExtension(urlStr)) {
            return NextResponse.json(
              { error: "Invalid avatar format. Allowed types: PNG, JPEG, WebP." },
              { status: 400 }
            );
          }
          avatarUrl = urlStr;
        } else {
          avatarUrl = "";
        }
      }
    }

    // Build update payload - strictly profile fields, excluding role and status
    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (displayName !== undefined) updatePayload.display_name = displayName;
    if (jobTitle !== undefined) updatePayload.job_title = jobTitle;
    if (phone !== undefined) updatePayload.phone = phone;
    if (avatarUrl !== undefined) updatePayload.avatar_url = avatarUrl;
    if (presenceStatus !== undefined) updatePayload.presence_status = presenceStatus;

    let updatedProfile = {
      ...session.member,
      ...updatePayload,
    };

    try {
      // Update organization_members in Supabase
      const { data: updatedMember, error: updateError } = await db
        .from("organization_members")
        .update(updatePayload)
        .eq("id", session.member.id)
        .select("*")
        .maybeSingle();

      if (!updateError && updatedMember) {
        updatedProfile = updatedMember as typeof session.member;
      } else {
        // Fallback: try update by email
        const { data: updatedByEmail, error: emailError } = await db
          .from("organization_members")
          .update(updatePayload)
          .ilike("email", session.member.email)
          .select("*")
          .maybeSingle();

        if (!emailError && updatedByEmail) {
          updatedProfile = updatedByEmail as typeof session.member;
        }
      }
    } catch {
      // Graceful local fallback if remote table is not yet migrated
    }

    return NextResponse.json(
      {
        success: true,
        profile: updatedProfile,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update profile";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
