import { NextRequest, NextResponse } from "next/server";
import { SupabaseClient, User } from "@supabase/supabase-js";
import crypto from "crypto";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  findAuthUserByEmail,
  findOrganizationMember,
  isSuperAdminEmail,
} from "@/lib/supabase/server";

/**
 * Password verifier supporting plaintext, SHA-256 hex, and salted hashes
 * for bootstrapping legacy database-seeded accounts into Supabase Auth.
 */
function verifyLegacyPassword(
  inputPassword: string,
  storedPassword?: string | null
): boolean {
  if (!storedPassword || !inputPassword) return false;

  if (storedPassword === inputPassword) {
    return true;
  }

  const sha256 = crypto.createHash("sha256").update(inputPassword).digest("hex");
  if (storedPassword.toLowerCase() === sha256.toLowerCase()) {
    return true;
  }

  if (storedPassword.includes(":")) {
    const [salt, storedHash] = storedPassword.split(":");
    if (salt && storedHash) {
      const saltedHash = crypto
        .createHash("sha256")
        .update(salt + inputPassword)
        .digest("hex");
      try {
        if (
          crypto.timingSafeEqual(
            Buffer.from(storedHash, "hex"),
            Buffer.from(saltedHash, "hex")
          )
        ) {
          return true;
        }
      } catch {
        if (storedHash.toLowerCase() === saltedHash.toLowerCase()) {
          return true;
        }
      }
    }
  }

  return false;
}

function expireCookieNames(
  response: NextResponse,
  request: NextRequest,
  includeSupabase: boolean
) {
  const expiredOpts = { path: "/", maxAge: 0, expires: new Date(0) };
  const legacyNames = [
    "lume_auth_session",
    "lume_user_role",
    "lume_superadmin_session",
    "lume_member_status",
  ];

  for (const name of legacyNames) {
    response.cookies.set(name, "", expiredOpts);
  }

  request.cookies.getAll().forEach((c) => {
    if (c.name.startsWith("lume_") || (includeSupabase && c.name.startsWith("sb-"))) {
      response.cookies.set(c.name, "", expiredOpts);
    }
  });
}

async function syncLastLogin(
  db: SupabaseClient,
  email: string,
  role: string,
  name: string
) {
  try {
    const { data: existing } = await db
      .from("login_credentials")
      .select("id")
      .ilike("email", email)
      .maybeSingle();

    if (existing) {
      await db
        .from("login_credentials")
        .update({
          role,
          name,
          last_login: new Date().toISOString(),
        })
        .eq("id", existing.id);
    }
  } catch {
    // Non-blocking audit update
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const rawPassword = typeof body.password === "string" ? body.password : "";

    if (!rawEmail || !rawPassword) {
      return NextResponse.json(
        { error: "Please enter both Email ID and Password." },
        { status: 400 }
      );
    }

    if (rawPassword.length < 6) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const supabaseSSR = await createSupabaseServerClient();
    const supabaseAdmin = createSupabaseAdminClient();
    const db = supabaseAdmin ?? supabaseSSR;

    // 1. Authenticate against Supabase Auth (auth.users)
    let authUser: User | null = null;
    let authReachable = true;
    const { data: signInData, error: signInError } =
      await supabaseSSR.auth.signInWithPassword({
        email: rawEmail,
        password: rawPassword,
      });

    if (!signInError && signInData?.user) {
      authUser = signInData.user;
    } else if (signInError) {
      const errMsg = signInError.message?.toLowerCase() || "";
      const errCode = (signInError as { code?: string }).code?.toLowerCase() || "";
      const errStatus = (signInError as { status?: number }).status;

      if (errStatus === 0 || errMsg === "fetch failed") {
        authReachable = false;
      }

      // Banned user in auth.users -> check if deactivated/suspended and return 403
      if (errCode === "user_banned" || errMsg.includes("banned")) {
        const member = await findOrganizationMember(db, "", rawEmail).catch(() => null);
        if (member?.status === "deactivated") {
          const res = NextResponse.json(
            {
              error:
                "Your employee account has been deactivated. Please contact your organization administrator.",
            },
            { status: 403 }
          );
          expireCookieNames(res, request, true);
          return res;
        }
        if (member?.organization_id) {
          const { data: orgRow } = await db
            .from("organizations")
            .select("status")
            .eq("id", member.organization_id)
            .maybeSingle();
          if (orgRow?.status === "suspended") {
            const res = NextResponse.json(
              {
                error:
                  "This organization account has been suspended. Please contact the Super Administrator.",
              },
              { status: 403 }
            );
            expireCookieNames(res, request, true);
            return res;
          }
        }
      }

      // 2. Bootstrap only if the account does NOT exist in auth.users yet,
      //    but has a valid seeded record in login_credentials or organizations.
      if (supabaseAdmin) {
        const existingAuth = await findAuthUserByEmail(supabaseAdmin, rawEmail);

        if (!existingAuth) {
          const [{ data: credRow }, { data: orgRow }] = await Promise.all([
            supabaseAdmin
              .from("login_credentials")
              .select("*")
              .ilike("email", rawEmail)
              .maybeSingle(),
            supabaseAdmin
              .from("organizations")
              .select("*")
              .ilike("email", rawEmail)
              .maybeSingle(),
          ]);

          const isSuperAdminSeed =
            isSuperAdminEmail(rawEmail) &&
            (credRow?.role === "super_admin" || orgRow?.role === "super_admin");

          const passwordMatches =
            verifyLegacyPassword(rawPassword, credRow?.password) ||
            verifyLegacyPassword(rawPassword, orgRow?.password);

          if (passwordMatches) {
            if (orgRow?.status === "suspended" && !isSuperAdminSeed) {
              const res = NextResponse.json(
                {
                  error:
                    "This organization account has been suspended. Please contact the Super Administrator.",
                },
                { status: 403 }
              );
              expireCookieNames(res, request, true);
              return res;
            }

            const roleMeta = isSuperAdminSeed ? "super_admin" : "organization";
            const nameMeta =
              orgRow?.name ||
              credRow?.name ||
              (isSuperAdminSeed ? "Lume Connect Super Admin" : rawEmail.split("@")[0]);

            const { data: created } = await supabaseAdmin.auth.admin.createUser({
              email: rawEmail,
              password: rawPassword,
              email_confirm: true,
              user_metadata: {
                role: roleMeta,
                org_name: nameMeta,
              },
            });

            if (created?.user) {
              const { data: retryData, error: retryErr } =
                await supabaseSSR.auth.signInWithPassword({
                  email: rawEmail,
                  password: rawPassword,
                });

              if (!retryErr && retryData?.user) {
                authUser = retryData.user;
              }
            }
          }
        }
      }
    }

    if (!authUser || !authUser.email) {
      if (!authReachable) {
        return NextResponse.json(
          {
            error:
              "Unable to reach Supabase authentication service. Check NEXT_PUBLIC_SUPABASE_URL in frontend/.env.local.",
          },
          { status: 503 }
        );
      }
      const res = NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
      expireCookieNames(res, request, false);
      return res;
    }

    // 3. Verify RBAC Role & Account Status
    // Case A: Super Admin
    if (isSuperAdminEmail(rawEmail)) {
      const [{ data: orgRow }, { data: credRow }] = await Promise.all([
        db.from("organizations").select("id, name, role").ilike("email", rawEmail).maybeSingle(),
        db
          .from("login_credentials")
          .select("id, name, role")
          .ilike("email", rawEmail)
          .maybeSingle(),
      ]);

      const metaRole =
        (authUser.user_metadata?.role as string | undefined) ||
        (authUser.app_metadata?.role as string | undefined);

      const hasConflictingRole =
        (orgRow?.role && orgRow.role !== "super_admin") ||
        (credRow?.role && credRow.role !== "super_admin");

      const isVerifiedSuperAdmin =
        orgRow?.role === "super_admin" ||
        credRow?.role === "super_admin" ||
        (!hasConflictingRole && metaRole === "super_admin");

      if (isVerifiedSuperAdmin) {
        const displayName =
          orgRow?.name ||
          credRow?.name ||
          (authUser.user_metadata?.org_name as string | undefined) ||
          "Lume Connect Super Admin";

        if (supabaseAdmin && authUser.user_metadata?.role !== "super_admin") {
          await supabaseAdmin.auth.admin
            .updateUserById(authUser.id, {
              user_metadata: {
                ...authUser.user_metadata,
                role: "super_admin",
                org_name: displayName,
              },
            })
            .catch(() => null);
        }

        await syncLastLogin(db, rawEmail, "super_admin", displayName);

        const res = NextResponse.json({
          success: true,
          message: "Super Admin authenticated successfully.",
          user: {
            id: authUser.id,
            email: rawEmail,
            role: "super_admin",
            name: displayName,
          },
          redirectUrl: "/superadmin/add-organization",
        });
        expireCookieNames(res, request, false);
        return res;
      }
    }

    // Case B: Organization Member (org_admin, manager, member)
    const member = await findOrganizationMember(db, authUser.id, rawEmail);

    if (!member) {
      await supabaseSSR.auth.signOut().catch(() => null);
      const res = NextResponse.json(
        {
          error:
            "No active organization membership found for this account. Please contact your administrator.",
        },
        { status: 403 }
      );
      expireCookieNames(res, request, true);
      return res;
    }

    if (member.status === "deactivated") {
      await supabaseSSR.auth.signOut().catch(() => null);
      const res = NextResponse.json(
        {
          error:
            "Your employee account has been deactivated. Please contact your organization administrator.",
        },
        { status: 403 }
      );
      expireCookieNames(res, request, true);
      return res;
    }

    const { data: organization } = await db
      .from("organizations")
      .select("id, name, status")
      .eq("id", member.organization_id)
      .maybeSingle();

    if (!organization || organization.status === "suspended") {
      await supabaseSSR.auth.signOut().catch(() => null);
      const res = NextResponse.json(
        {
          error:
            "This organization account has been suspended. Please contact the Super Administrator.",
        },
        { status: 403 }
      );
      expireCookieNames(res, request, true);
      return res;
    }

    if (!["org_admin", "manager", "member"].includes(member.role)) {
      await supabaseSSR.auth.signOut().catch(() => null);
      const res = NextResponse.json(
        { error: "Invalid organization member role." },
        { status: 403 }
      );
      expireCookieNames(res, request, true);
      return res;
    }

    // Link user_id and activate invited member on first successful sign-in
    const memberUpdates: Record<string, unknown> = {};
    if (!member.user_id) {
      memberUpdates.user_id = authUser.id;
    }
    if (member.status === "invited") {
      memberUpdates.status = "active";
    }
    if (Object.keys(memberUpdates).length > 0) {
      memberUpdates.updated_at = new Date().toISOString();
      try {
        await db
          .from("organization_members")
          .update(memberUpdates)
          .eq("id", member.id);
      } catch {
        // Non-blocking member link/activation update
      }
    }

    // Sync user_metadata with real RBAC role and org_id
    if (
      supabaseAdmin &&
      (authUser.user_metadata?.role !== member.role ||
        authUser.user_metadata?.org_id !== organization.id)
    ) {
      await supabaseAdmin.auth.admin
        .updateUserById(authUser.id, {
          user_metadata: {
            ...authUser.user_metadata,
            role: member.role,
            org_id: organization.id,
            org_name: organization.name,
          },
        })
        .catch(() => null);
    }

    await Promise.all([
      Promise.resolve(
        db
          .from("organizations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", organization.id)
      ).catch(() => null),
      syncLastLogin(
        db,
        rawEmail,
        member.role,
        member.display_name || organization.name
      ),
    ]);

    const res = NextResponse.json({
      success: true,
      message: "Authenticated successfully.",
      user: {
        id: authUser.id,
        email: member.email,
        role: member.role,
        status: "active",
        name: organization.name,
        org_id: organization.id,
        member_id: member.id,
        display_name: member.display_name || organization.name,
        job_title: member.job_title ?? undefined,
        phone: member.phone ?? undefined,
        avatar_url: member.avatar_url ?? undefined,
        presence_status: member.presence_status,
      },
      redirectUrl: "/organization/dashboard",
    });
    expireCookieNames(res, request, false);
    return res;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Internal authentication error";
    console.error("[API /api/auth/login] Exception:", msg);
    return NextResponse.json(
      { error: "Unable to complete authentication." },
      { status: 500 }
    );
  }
}
