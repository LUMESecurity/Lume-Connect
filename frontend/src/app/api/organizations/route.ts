import { NextResponse } from "next/server";
import {
  createSupabaseAdminClient,
  findAuthUserByEmail,
  isSuperAdminEmail,
  verifySuperAdminSession,
} from "@/lib/supabase/server";

function formatErrorDetails(err: unknown, fallback: string): {
  message: string;
  cause: string | null;
} {
  if (!(err instanceof Error)) {
    return { message: fallback, cause: null };
  }

  const rawCause = (err as Error & { cause?: unknown }).cause;
  let causeText: string | null = null;

  if (rawCause instanceof Error) {
    const causeExtras = rawCause as Error & {
      code?: string;
      syscall?: string;
      hostname?: string;
      errno?: number | string;
    };
    const parts = [
      causeExtras.code,
      causeExtras.syscall,
      causeExtras.hostname,
      rawCause.message,
    ].filter(Boolean);
    causeText = parts.join(" ");
  } else if (typeof rawCause === "string" && rawCause.trim()) {
    causeText = rawCause.trim();
  } else if (rawCause && typeof rawCause === "object") {
    try {
      causeText = JSON.stringify(rawCause);
    } catch {
      causeText = String(rawCause);
    }
  }

  const message = causeText ? `${err.message} (${causeText})` : err.message;
  return { message: message || fallback, cause: causeText };
}

// GET /api/organizations - Fetch all organizations (verified Super Admin only)
export async function GET(request: Request) {
  try {
    const session = await verifySuperAdminSession(request);
    if (!session.user || !session.isSuperAdmin) {
      return NextResponse.json(
        { error: session.error || "Forbidden", data: [] },
        { status: session.status }
      );
    }

    const supabaseAdmin = createSupabaseAdminClient();
    if (!supabaseAdmin) {
      console.error(
        "[API GET /api/organizations] Missing SUPABASE_SERVICE_ROLE_KEY."
      );
      return NextResponse.json(
        {
          error:
            "Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required to list organizations.",
          data: [],
        },
        { status: 500 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("organizations")
      .select("id, name, email, role, created_at, updated_at")
      .neq("role", "super_admin")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[API GET /api/organizations] Supabase error:", error);
      const errorMessage = error.details
        ? `${error.message} (${error.details})`
        : error.message;
      return NextResponse.json(
        {
          error: errorMessage,
          details: error.details ?? null,
          hint: error.hint ?? null,
          code: error.code ?? null,
          data: [],
        },
        { status: 500 }
      );
    }

    const organizations = (data || []).filter(
      (org) => org.role !== "super_admin" && !isSuperAdminEmail(org.email)
    );

    return NextResponse.json({ success: true, data: organizations });
  } catch (err: unknown) {
    const formatted = formatErrorDetails(err, "Failed to fetch organizations");
    console.error("[API GET /api/organizations] Exception:", formatted.message);
    return NextResponse.json(
      { error: formatted.message, cause: formatted.cause, data: [] },
      { status: 500 }
    );
  }
}

// POST /api/organizations - Add new organization and register confirmed auth user in Supabase
export async function POST(request: Request) {
  try {
    const session = await verifySuperAdminSession(request);
    if (!session.user || !session.isSuperAdmin) {
      return NextResponse.json(
        { error: session.error || "Forbidden" },
        { status: session.status }
      );
    }

    const body = await request.json();
    const { name, email, password } = body;

    const trimmedName = name?.trim();
    const trimmedEmail = email?.trim()?.toLowerCase();
    const orgPassword = password?.trim();

    if (!trimmedName || !trimmedEmail || !orgPassword) {
      return NextResponse.json(
        { error: "Name, Email, and Password are all required." },
        { status: 400 }
      );
    }

    if (orgPassword.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }

    if (isSuperAdminEmail(trimmedEmail)) {
      return NextResponse.json(
        { error: "Cannot provision a tenant using the Super Admin email." },
        { status: 400 }
      );
    }

    const supabaseAdmin = createSupabaseAdminClient();
    if (!supabaseAdmin) {
      console.error(
        "[API POST /api/organizations] Missing SUPABASE_SERVICE_ROLE_KEY."
      );
      return NextResponse.json(
        {
          error:
            "Server configuration error: SUPABASE_SERVICE_ROLE_KEY is required to create organizations and provision Auth users.",
        },
        { status: 500 }
      );
    }

    // Prevent duplicate organization emails
    const { data: existingOrg, error: lookupError } = await supabaseAdmin
      .from("organizations")
      .select("id")
      .ilike("email", trimmedEmail)
      .maybeSingle();

    if (lookupError) {
      console.error(
        "[API POST /api/organizations] Duplicate check error:",
        lookupError
      );
      return NextResponse.json(
        {
          error: `Failed to verify existing organizations: ${lookupError.message}`,
          details: lookupError.details ?? null,
          hint: lookupError.hint ?? null,
          code: lookupError.code ?? null,
        },
        { status: 500 }
      );
    }

    if (existingOrg) {
      return NextResponse.json(
        { error: "An organization with this email already exists." },
        { status: 409 }
      );
    }

    // 1. Register Supabase Auth User via Admin API (so organization can log in via Supabase Auth)
    let authUserId: string | undefined;
    let createdNewAuthUser = false;

    const { data: createdAuth, error: createAuthError } =
      await supabaseAdmin.auth.admin.createUser({
        email: trimmedEmail,
        password: orgPassword,
        email_confirm: true,
        user_metadata: {
          role: "organization",
          org_name: trimmedName,
        },
      });

    if (createAuthError) {
      const existingAuthUser = await findAuthUserByEmail(
        supabaseAdmin,
        trimmedEmail
      );
      if (existingAuthUser) {
        const { data: updatedAuth, error: updateAuthError } =
          await supabaseAdmin.auth.admin.updateUserById(existingAuthUser.id, {
            password: orgPassword,
            email_confirm: true,
            user_metadata: {
              role: "organization",
              org_name: trimmedName,
            },
          });

        if (updateAuthError) {
          console.error(
            "[API POST /api/organizations] Auth update error:",
            updateAuthError
          );
          return NextResponse.json(
            {
              error: `Failed to update existing Supabase Auth user: ${updateAuthError.message}`,
              code: updateAuthError.code ?? null,
            },
            { status: 500 }
          );
        }
        authUserId = updatedAuth.user?.id || existingAuthUser.id;
      } else {
        console.error(
          "[API POST /api/organizations] Auth create error:",
          createAuthError
        );
        return NextResponse.json(
          {
            error: `Failed to create Supabase Auth user: ${createAuthError.message}`,
            code: createAuthError.code ?? null,
          },
          { status: 500 }
        );
      }
    } else {
      authUserId = createdAuth.user?.id;
      createdNewAuthUser = Boolean(authUserId);
    }

    // 2. Insert record into public.organizations using Service Role client (bypasses RLS)
    const basePayload: Record<string, string> = {
      name: trimmedName,
      email: trimmedEmail,
      password: orgPassword,
      role: "organization",
    };

    let orgData = null;
    let orgError = null;

    if (authUserId) {
      const attemptWithUserId = await supabaseAdmin
        .from("organizations")
        .insert([{ ...basePayload, user_id: authUserId }])
        .select("id, name, email, role, created_at, updated_at")
        .single();

      if (
        attemptWithUserId.error &&
        attemptWithUserId.error.message?.includes("user_id")
      ) {
        const fallbackAttempt = await supabaseAdmin
          .from("organizations")
          .insert([basePayload])
          .select("id, name, email, role, created_at, updated_at")
          .single();
        orgData = fallbackAttempt.data;
        orgError = fallbackAttempt.error;
      } else {
        orgData = attemptWithUserId.data;
        orgError = attemptWithUserId.error;
      }
    } else {
      const attempt = await supabaseAdmin
        .from("organizations")
        .insert([basePayload])
        .select("id, name, email, role, created_at, updated_at")
        .single();
      orgData = attempt.data;
      orgError = attempt.error;
    }

    if (orgError || !orgData) {
      console.error("[API POST /api/organizations] Table insert error:", orgError);

      // Roll back orphaned Auth user if table insert failed
      let cleanupError: string | null = null;
      if (authUserId && createdNewAuthUser) {
        const { error: deleteAuthErr } =
          await supabaseAdmin.auth.admin.deleteUser(authUserId);
        if (deleteAuthErr) {
          cleanupError = deleteAuthErr.message;
          console.error(
            "[API POST /api/organizations] Orphaned auth user cleanup error:",
            deleteAuthErr
          );
        }
      }

      const messageParts = [
        `Failed to insert organization into public.organizations: ${
          orgError?.message || "No record returned."
        }`,
      ];
      if (orgError?.details) messageParts.push(`Details: ${orgError.details}`);
      if (orgError?.hint) messageParts.push(`Hint: ${orgError.hint}`);
      if (orgError?.code) messageParts.push(`Code: ${orgError.code}`);
      if (cleanupError) {
        messageParts.push(`Auth user cleanup error: ${cleanupError}`);
      }

      return NextResponse.json(
        {
          error: messageParts.join(" — "),
          details: orgError?.details ?? null,
          hint: orgError?.hint ?? null,
          code: orgError?.code ?? null,
          authUserCleanedUp: Boolean(
            authUserId && createdNewAuthUser && !cleanupError
          ),
        },
        { status: 500 }
      );
    }

    // 3. Provision initial org_admin member row in public.organization_members
    const { data: existingMember, error: memberLookupErr } = await supabaseAdmin
      .from("organization_members")
      .select("id")
      .eq("organization_id", orgData.id)
      .ilike("email", trimmedEmail)
      .limit(1)
      .maybeSingle();

    if (memberLookupErr) {
      console.warn(
        "[API POST /api/organizations] Member lookup warning:",
        memberLookupErr.message
      );
    }

    if (!existingMember) {
      const { error: memberInsertErr } = await supabaseAdmin
        .from("organization_members")
        .insert([
          {
            organization_id: orgData.id,
            user_id: authUserId ?? null,
            email: trimmedEmail,
            display_name: trimmedName,
            job_title: "Organization Admin",
            role: "org_admin",
            status: "active",
            presence_status: "available",
          },
        ]);

      if (memberInsertErr) {
        console.error(
          "[API POST /api/organizations] Failed to provision initial org_admin member:",
          memberInsertErr
        );
        return NextResponse.json(
          {
            error: `Organization created, but failed to provision initial Organization Admin member: ${memberInsertErr.message}`,
          },
          { status: 500 }
        );
      }
    }

    // 4. Sync to dedicated login_credentials table if it exists
    try {
      await supabaseAdmin.from("login_credentials").upsert(
        [
          {
            email: trimmedEmail,
            password: orgPassword,
            role: "organization",
            name: trimmedName,
            last_login: new Date().toISOString(),
          },
        ],
        { onConflict: "email" }
      );
    } catch {
      // Graceful fallback if login_credentials table is not created yet
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          ...orgData,
          password: orgPassword,
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const formatted = formatErrorDetails(err, "Server error saving organization");
    console.error("[API POST /api/organizations] Exception:", formatted.message);
    return NextResponse.json(
      { error: formatted.message, cause: formatted.cause },
      { status: 500 }
    );
  }
}
