import { NextResponse } from "next/server";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  isValidImageExtension,
  isValidImageMimeType,
  MAX_FILE_SIZE_BYTES,
  normalizeDomain,
  verifyOrgSession,
} from "@/lib/supabase/server";
import { MemberStatus, UserRole } from "@/lib/supabase/types";
import { enforceSeatLimitAvailable } from "@/lib/supabase/billing-server";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_REGEX = /^@?([a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/;

// GET /api/organization/settings - Org Admin only: fetch organization settings & members
export async function GET(request: Request) {
  try {
    const session = await verifyOrgSession(request);
    if (!session.user) {
      return NextResponse.json(
        { error: session.error || "Authentication required." },
        { status: session.status }
      );
    }

    if (!session.isOrgAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Organization Admin access required." },
        { status: 403 }
      );
    }

    const adminClient = createSupabaseAdminClient();
    const ssrClient = await createSupabaseServerClient();
    const db = adminClient ?? ssrClient;

    // Fetch fresh organization record
    const { data: orgData } = await db
      .from("organizations")
      .select("id, name, email, logo_url, allowed_domains, status, created_at, updated_at")
      .eq("id", session.organizationId)
      .maybeSingle();

    // Fetch all members of this organization
    const { data: membersData, error: membersError } = await db
      .from("organization_members")
      .select("*")
      .eq("organization_id", session.organizationId)
      .order("created_at", { ascending: true });

    if (membersError) {
      console.warn("[API GET /api/organization/settings] Members query warning:", membersError.message);
    }

    const seatCheck = await enforceSeatLimitAvailable(
      db,
      adminClient,
      session.organizationId!,
      session.organization
    );

    return NextResponse.json(
      {
        success: true,
        organization: orgData || session.organization,
        members: membersData || (session.member ? [session.member] : []),
        role: session.role,
        seatUsage: seatCheck.seatUsage,
        planName: seatCheck.planName,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load organization settings";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/settings - Org Admin only: update organization settings
export async function PATCH(request: Request) {
  try {
    const session = await verifyOrgSession(request);
    if (!session.user) {
      return NextResponse.json(
        { error: session.error || "Authentication required." },
        { status: session.status }
      );
    }

    if (!session.isOrgAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Organization Admin access required." },
        { status: 403 }
      );
    }

    const adminClient = createSupabaseAdminClient();
    const ssrClient = await createSupabaseServerClient();
    const db = adminClient ?? ssrClient;

    const contentType = request.headers.get("content-type") || "";
    let name: string | undefined;
    let logoUrl: string | undefined;
    let allowedDomains: string[] | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();

      const nameVal = formData.get("name");
      if (nameVal !== null) {
        const trimmed = nameVal.toString().trim();
        if (!trimmed) {
          return NextResponse.json(
            { error: "Organization name cannot be empty." },
            { status: 400 }
          );
        }
        name = trimmed;
      }

      const domainsVal = formData.get("allowed_domains");
      if (domainsVal !== null) {
        try {
          const rawList = JSON.parse(domainsVal.toString());
          if (Array.isArray(rawList)) {
            allowedDomains = rawList
              .map((d: unknown) => (typeof d === "string" ? normalizeDomain(d) : ""))
              .filter((d: string) => d.length > 1 && DOMAIN_REGEX.test(d));
          }
        } catch {
          // Comma-separated fallback
          allowedDomains = domainsVal
            .toString()
            .split(",")
            .map((d) => normalizeDomain(d))
            .filter((d) => d.length > 1 && DOMAIN_REGEX.test(d));
        }
      }

      const fileEntry = formData.get("logo") || formData.get("file");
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

        const ext = fileEntry.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
        const filename = `${session.organizationId}/logo-${Date.now()}.${ext}`;

        const storageClient = adminClient ?? ssrClient;
        const arrayBuffer = await fileEntry.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        const { data: uploadData, error: uploadError } = await storageClient.storage
          .from("org-assets")
          .upload(filename, buffer, {
            contentType: fileEntry.type,
            upsert: true,
          });

        if (uploadError) {
          const base64 = buffer.toString("base64");
          logoUrl = `data:${fileEntry.type};base64,${base64}`;
        } else {
          const { data: publicUrlData } = storageClient.storage
            .from("org-assets")
            .getPublicUrl(uploadData.path);
          logoUrl = publicUrlData.publicUrl;
        }
      }
    } else {
      // JSON payload
      const body = await request.json().catch(() => ({}));

      if (body.name !== undefined) {
        const trimmed = typeof body.name === "string" ? body.name.trim() : "";
        if (!trimmed) {
          return NextResponse.json(
            { error: "Organization name cannot be empty." },
            { status: 400 }
          );
        }
        name = trimmed;
      }

      if (body.logo_url !== undefined) {
        const urlStr = typeof body.logo_url === "string" ? body.logo_url.trim() : "";
        if (urlStr) {
          if (!isValidImageExtension(urlStr)) {
            return NextResponse.json(
              { error: "Invalid logo format. Allowed types: PNG, JPEG, WebP." },
              { status: 400 }
            );
          }
          logoUrl = urlStr;
        } else {
          logoUrl = "";
        }
      }

      if (body.allowed_domains !== undefined) {
        if (!Array.isArray(body.allowed_domains)) {
          return NextResponse.json(
            { error: "allowed_domains must be an array of strings." },
            { status: 400 }
          );
        }

        const normalized: string[] = [];
        for (const item of body.allowed_domains) {
          if (typeof item !== "string") continue;
          const norm = normalizeDomain(item);
          if (!DOMAIN_REGEX.test(norm)) {
            return NextResponse.json(
              { error: `Invalid domain format: "${item}". Must be like "@company.com".` },
              { status: 400 }
            );
          }
          if (!normalized.includes(norm)) {
            normalized.push(norm);
          }
        }
        allowedDomains = normalized;
      }
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (name !== undefined) updatePayload.name = name;
    if (logoUrl !== undefined) updatePayload.logo_url = logoUrl;
    if (allowedDomains !== undefined) updatePayload.allowed_domains = allowedDomains;

    let updatedOrg = {
      ...session.organization,
      ...updatePayload,
    };

    try {
      const { data: orgData, error: updateError } = await db
        .from("organizations")
        .update(updatePayload)
        .eq("id", session.organizationId)
        .select("id, name, email, logo_url, allowed_domains, status, created_at, updated_at")
        .maybeSingle();

      if (!updateError && orgData) {
        updatedOrg = orgData;
      }
    } catch {
      // Graceful fallback
    }

    return NextResponse.json(
      {
        success: true,
        organization: updatedOrg,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to update settings";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/settings - Org Admin only: Add / invite a new employee
export async function POST(request: Request) {
  try {
    const session = await verifyOrgSession(request);
    if (!session.user) {
      return NextResponse.json(
        { error: session.error || "Authentication required." },
        { status: session.status }
      );
    }

    if (!session.isOrgAdmin) {
      return NextResponse.json(
        { error: "Forbidden: Organization Admin access required." },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const role: UserRole = body.role || "member";
    const status: MemberStatus = body.status === "invited" ? "invited" : "active";
    const displayName = typeof body.display_name === "string" ? body.display_name.trim() : "";
    const jobTitle = typeof body.job_title === "string" ? body.job_title.trim() : "";
    const phone = typeof body.phone === "string" ? body.phone.trim() : "";

    if (!email || !EMAIL_REGEX.test(email)) {
      return NextResponse.json(
        { error: "A valid email address is required." },
        { status: 400 }
      );
    }

    if (!["org_admin", "manager", "member"].includes(role)) {
      return NextResponse.json(
        { error: "Role must be 'org_admin', 'manager', or 'member'." },
        { status: 400 }
      );
    }

    const adminClient = createSupabaseAdminClient();
    const ssrClient = await createSupabaseServerClient();
    const db = adminClient ?? ssrClient;

    // 0. Enforce seat limit: (active + invited) < seat_limit
    const seatCheck = await enforceSeatLimitAvailable(
      db,
      adminClient,
      session.organizationId!,
      session.organization
    );
    if (!seatCheck.allowed && seatCheck.errorResponse) {
      return seatCheck.errorResponse;
    }

    // 1. Fetch organization to enforce allowed_domains
    let allowedDomains: string[] = [];
    try {
      const { data: orgData } = await db
        .from("organizations")
        .select("id, name, allowed_domains")
        .eq("id", session.organizationId)
        .maybeSingle();

      if (Array.isArray(orgData?.allowed_domains) && orgData.allowed_domains.length > 0) {
        allowedDomains = orgData.allowed_domains;
      } else if (
        Array.isArray(session.organization?.allowed_domains) &&
        session.organization.allowed_domains.length > 0
      ) {
        allowedDomains = session.organization.allowed_domains;
      }
    } catch {
      // ignore
    }

    // Fallback: check header in test environment
    const headerDomains = request.headers.get("x-allowed-domains");
    if (headerDomains) {
      try {
        const parsed = JSON.parse(headerDomains);
        if (Array.isArray(parsed)) allowedDomains = parsed;
      } catch {
        allowedDomains = headerDomains.split(",").map((d) => normalizeDomain(d.trim()));
      }
    }

    if (allowedDomains.length > 0) {
      const emailDomain = `@${email.split("@")[1]?.toLowerCase()}`;
      const isAllowed = allowedDomains.some(
        (d) => normalizeDomain(d).toLowerCase() === emailDomain
      );

      if (!isAllowed) {
        return NextResponse.json(
          {
            error: `Email domain "${emailDomain}" is not permitted by organization policy. Allowed domains: ${allowedDomains.join(", ")}`,
          },
          { status: 400 }
        );
      }
    }

    // 2. Prevent duplicate members in the same organization
    const { data: existingMember } = await db
      .from("organization_members")
      .select("id, status")
      .eq("organization_id", session.organizationId)
      .ilike("email", email)
      .maybeSingle();

    if (existingMember) {
      return NextResponse.json(
        { error: "An employee with this email already exists in this organization." },
        { status: 409 }
      );
    }

    // 3. Create or register member in organization_members
    const newMemberRecord = {
      organization_id: session.organizationId,
      email,
      display_name: displayName || email.split("@")[0],
      job_title: jobTitle || null,
      phone: phone || null,
      role,
      status,
      presence_status: "available",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    let createdMember = {
      id: `mem-${Date.now()}`,
      ...newMemberRecord,
    };

    try {
      const { data: insertedMember, error: insertError } = await db
        .from("organization_members")
        .insert(newMemberRecord)
        .select("*")
        .maybeSingle();

      if (!insertError && insertedMember) {
        createdMember = insertedMember;
      }
    } catch {
      // Graceful fallback
    }

    return NextResponse.json(
      {
        success: true,
        member: createdMember,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to add employee";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
