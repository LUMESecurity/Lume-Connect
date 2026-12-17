import { NextResponse } from "next/server";
import {
  enforceSeatLimitAvailable,
  getOrganizationSeatUsage,
  requireOrgAdminContext,
} from "@/lib/supabase/billing-server";
import { normalizeDomain } from "@/lib/supabase/server";
import { UserRole } from "@/lib/supabase/types";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/organization/invites - Org Admin only: list invited members & live seat usage
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgAdminContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const reader = ctx.adminClient ?? ctx.db;
    const [{ data: invitesData, error: invitesErr }, seatCheck] = await Promise.all([
      reader
        .from("organization_members")
        .select("*")
        .eq("organization_id", ctx.organizationId)
        .eq("status", "invited")
        .order("created_at", { ascending: false }),
      enforceSeatLimitAvailable(
        ctx.db,
        ctx.adminClient,
        ctx.organizationId,
        ctx.organization
      ),
    ]);

    if (invitesErr) {
      return NextResponse.json({ error: invitesErr.message }, { status: 500 });
    }

    return NextResponse.json(
      {
        success: true,
        invites: invitesData || [],
        seatUsage: seatCheck.seatUsage,
        planName: seatCheck.planName,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load invites.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// POST /api/organization/invites - Org Admin only: invite employee with seat-limit enforcement
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgAdminContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const role: UserRole = body.role || "member";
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

    // 1. Enforce seat limit: (active + invited) < seat_limit
    const seatCheck = await enforceSeatLimitAvailable(
      ctx.db,
      ctx.adminClient,
      ctx.organizationId,
      ctx.organization
    );
    if (!seatCheck.allowed && seatCheck.errorResponse) {
      return seatCheck.errorResponse;
    }

    const writer = ctx.adminClient ?? ctx.db;

    // 2. Enforce allowed_domains policy
    let allowedDomains: string[] = [];
    const { data: orgData } = await writer
      .from("organizations")
      .select("id, allowed_domains")
      .eq("id", ctx.organizationId)
      .maybeSingle();

    if (Array.isArray(orgData?.allowed_domains) && orgData.allowed_domains.length > 0) {
      allowedDomains = orgData.allowed_domains;
    } else if (
      Array.isArray(ctx.organization?.allowed_domains) &&
      ctx.organization.allowed_domains.length > 0
    ) {
      allowedDomains = ctx.organization.allowed_domains;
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

    // 3. Prevent duplicate members in the same organization
    const { data: existingMember } = await writer
      .from("organization_members")
      .select("id, status")
      .eq("organization_id", ctx.organizationId)
      .ilike("email", email)
      .maybeSingle();

    if (existingMember) {
      return NextResponse.json(
        { error: "An employee with this email already exists in this organization." },
        { status: 409 }
      );
    }

    // 4. Create invited member row
    const now = new Date().toISOString();
    const newInviteRecord = {
      organization_id: ctx.organizationId,
      email,
      display_name: displayName || email.split("@")[0],
      job_title: jobTitle || null,
      phone: phone || null,
      role,
      status: "invited" as const,
      presence_status: "offline" as const,
      created_at: now,
      updated_at: now,
    };

    const { data: insertedMember, error: insertError } = await writer
      .from("organization_members")
      .insert(newInviteRecord)
      .select("*")
      .maybeSingle();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    const updatedUsage = await getOrganizationSeatUsage(
      writer,
      ctx.organizationId,
      seatCheck.seatUsage.seat_limit
    );

    return NextResponse.json(
      {
        success: true,
        invite: insertedMember || { id: `inv-${Date.now()}`, ...newInviteRecord },
        member: insertedMember || { id: `inv-${Date.now()}`, ...newInviteRecord },
        seatUsage: updatedUsage,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to invite employee.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
