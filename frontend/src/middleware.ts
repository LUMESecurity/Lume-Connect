import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

const DEFAULT_SUPABASE_URL = "https://ujhuxmfsvfnnmrspgkqc.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_s1_F6J0hTD6ciaDvHEYipA_SvdKhmxq";
const SUPER_ADMIN_EMAILS = ["admin@lumeconnect.com", "admin@lumeconnect.in"];

function sanitizeEnv(value?: string): string {
  if (!value) return "";
  return value.replace(/\r/g, "").trim().replace(/^["']|["']$/g, "").trim();
}

function getSupabaseEndpoint(): { url: string; anonKey: string; serviceKey: string | null } {
  const rawUrl = sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const url =
    !rawUrl ||
    rawUrl.includes("your-project.supabase.co") ||
    rawUrl.includes("placeholder.supabase.co")
      ? DEFAULT_SUPABASE_URL
      : rawUrl;

  const rawAnon =
    sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY) ||
    sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  const anonKey =
    !rawAnon || rawAnon === "your-anon-key-here" || rawAnon === "placeholder-key"
      ? DEFAULT_SUPABASE_ANON_KEY
      : rawAnon;

  const rawService = sanitizeEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const serviceKey =
    !rawService ||
    rawService === "your-service-role-key-here" ||
    rawService.includes("<") ||
    /\s/.test(rawService)
      ? null
      : rawService;

  return { url, anonKey, serviceKey };
}

function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return SUPER_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

function clearAuthCookies(
  response: NextResponse,
  request: NextRequest,
  includeSupabase = true
) {
  const expiredOpts = { path: "/", maxAge: 0, expires: new Date(0) };
  const legacyCookies = [
    "lume_auth_session",
    "lume_user_role",
    "lume_superadmin_session",
    "lume_member_status",
  ];

  for (const name of legacyCookies) {
    response.cookies.set(name, "", expiredOpts);
  }

  request.cookies.getAll().forEach((c) => {
    if (
      c.name.startsWith("lume_") ||
      (includeSupabase && c.name.startsWith("sb-") && !c.name.includes("code-verifier"))
    ) {
      response.cookies.set(c.name, "", expiredOpts);
    }
  });
}

function redirectToLogin(
  request: NextRequest,
  options?: { reason?: string; redirectPath?: string; clearSupabase?: boolean }
) {
  const loginUrl = new URL("/login", request.url);
  if (options?.reason) {
    loginUrl.searchParams.set("error", options.reason);
  }
  if (options?.redirectPath) {
    loginUrl.searchParams.set("redirect", options.redirectPath);
  }
  const response = NextResponse.redirect(loginUrl);
  clearAuthCookies(response, request, options?.clearSupabase ?? true);
  return response;
}

async function resolveVerifiedRole(
  db: SupabaseClient,
  userId: string,
  email: string,
  metaRole?: string
): Promise<
  | { allowed: true; role: "super_admin" | "org_admin" | "manager" | "member" }
  | { allowed: false; reason: string }
> {
  const normalizedEmail = email.trim().toLowerCase();

  if (isSuperAdminEmail(normalizedEmail)) {
    const [{ data: orgRow }, { data: credRow }] = await Promise.all([
      db.from("organizations").select("role").ilike("email", normalizedEmail).maybeSingle(),
      db.from("login_credentials").select("role").ilike("email", normalizedEmail).maybeSingle(),
    ]);

    const hasConflictingRole =
      (orgRow?.role && orgRow.role !== "super_admin") ||
      (credRow?.role && credRow.role !== "super_admin");

    if (
      orgRow?.role === "super_admin" ||
      credRow?.role === "super_admin" ||
      (!hasConflictingRole && metaRole === "super_admin")
    ) {
      return { allowed: true, role: "super_admin" };
    }
  }

  let member: { organization_id: string; role: string; status: string } | null = null;

  const { data: byUserId } = await db
    .from("organization_members")
    .select("organization_id, role, status")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();

  if (byUserId) {
    member = byUserId;
  } else {
    const { data: byEmail } = await db
      .from("organization_members")
      .select("organization_id, role, status")
      .ilike("email", normalizedEmail)
      .limit(1)
      .maybeSingle();
    if (byEmail) {
      member = byEmail;
    }
  }

  if (!member) {
    return { allowed: false, reason: "no_membership" };
  }

  if (member.status === "deactivated") {
    return { allowed: false, reason: "account_deactivated" };
  }

  const { data: org } = await db
    .from("organizations")
    .select("status")
    .eq("id", member.organization_id)
    .maybeSingle();

  if (org?.status === "suspended") {
    return { allowed: false, reason: "org_suspended" };
  }

  if (
    member.role !== "org_admin" &&
    member.role !== "manager" &&
    member.role !== "member"
  ) {
    return { allowed: false, reason: "invalid_role" };
  }

  return { allowed: true, role: member.role };
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Redirect legacy login and root path to unified /login
  if (pathname === "/" || pathname === "/superadmin/login") {
    const loginUrl = new URL(`/login${search}`, request.url);
    return NextResponse.redirect(loginUrl);
  }

  // Allow password reset flow without requiring an active workspace session
  if (pathname.startsWith("/auth/reset-password")) {
    return NextResponse.next();
  }

  const { url, anonKey, serviceKey } = getSupabaseEndpoint();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Strictly verify Supabase JWT with getUser() — never trust lume_auth_session / lume_user_role cookies
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user || !user.email) {
    if (pathname.startsWith("/superadmin") || pathname.startsWith("/organization")) {
      return redirectToLogin(request, { redirectPath: pathname, clearSupabase: true });
    }

    // On /login, purge any forged or stale lume_* cookies
    clearAuthCookies(response, request, false);
    return response;
  }

  const adminClient = serviceKey
    ? createClient(url, serviceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : null;

  const db = adminClient ?? supabase;
  const metaRole =
    (user.user_metadata?.role as string | undefined) ||
    (user.app_metadata?.role as string | undefined);

  const resolution = await resolveVerifiedRole(db, user.id, user.email, metaRole);

  if (!resolution.allowed) {
    await supabase.auth.signOut().catch(() => null);
    return redirectToLogin(request, {
      reason: resolution.reason,
      clearSupabase: true,
    });
  }

  const { role } = resolution;

  // 1. Protect /superadmin routes
  if (pathname.startsWith("/superadmin")) {
    if (role !== "super_admin") {
      return NextResponse.redirect(new URL("/organization/dashboard", request.url));
    }
    return response;
  }

  // 2. Protect /organization routes
  if (pathname.startsWith("/organization")) {
    return response;
  }

  // 3. Authenticated user visiting /login -> route by verified role
  if (pathname === "/login") {
    if (role === "super_admin") {
      return NextResponse.redirect(new URL("/superadmin/add-organization", request.url));
    }
    return NextResponse.redirect(new URL("/organization/dashboard", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/auth/reset-password",
    "/superadmin/:path*",
    "/organization/:path*",
  ],
};
