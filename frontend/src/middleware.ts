import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const DEFAULT_SUPABASE_URL = "https://ujhuxmfsvfnnmrspgkqc.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_s1_F6J0hTD6ciaDvHEYipA_SvdKhmxq";

function getSupabaseEndpoint(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || DEFAULT_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || DEFAULT_SUPABASE_ANON_KEY;
  return { url, key };
}

function clearSessionAndRedirect(request: NextRequest, reason = "account_deactivated") {
  const loginUrl = new URL("/superadmin/login", request.url);
  loginUrl.searchParams.set("error", reason);
  const response = NextResponse.redirect(loginUrl);

  const expiredOpts = { path: "/", maxAge: 0, expires: new Date(0) };
  response.cookies.set("lume_auth_session", "", expiredOpts);
  response.cookies.set("lume_user_role", "", expiredOpts);
  response.cookies.set("lume_superadmin_session", "", expiredOpts);
  response.cookies.set("lume_member_status", "", expiredOpts);

  request.cookies.getAll().forEach((c) => {
    if (c.name.startsWith("sb-") && c.name.includes("-auth-token")) {
      response.cookies.set(c.name, "", expiredOpts);
    }
  });

  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const roleCookie = request.cookies.get("lume_user_role")?.value;
  const authSessionCookie = request.cookies.get("lume_auth_session")?.value;
  const memberStatusCookie = request.cookies.get("lume_member_status")?.value;
  const legacySessionCookie = request.cookies.get("lume_superadmin_session")?.value;
  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));

  const isAuthenticated = Boolean(
    authSessionCookie || legacySessionCookie || hasSupabaseCookie
  );

  // Fast check: if member status cookie indicates deactivated, immediately terminate session
  if (memberStatusCookie === "deactivated") {
    return clearSessionAndRedirect(request, "account_deactivated");
  }

  // Parse session if present
  let role = roleCookie;
  let sessionEmail: string | undefined;
  let sessionStatus: string | undefined;

  if (authSessionCookie) {
    try {
      const parsed = JSON.parse(decodeURIComponent(authSessionCookie));
      role = role || parsed.role;
      sessionEmail = parsed.email;
      sessionStatus = parsed.status;
    } catch {
      // ignore
    }
  }

  // If session status in cookie is deactivated, immediately log out
  if (sessionStatus === "deactivated") {
    return clearSessionAndRedirect(request, "account_deactivated");
  }

  // 1. Protect /superadmin routes (except /superadmin/login)
  if (pathname.startsWith("/superadmin") && pathname !== "/superadmin/login") {
    if (!isAuthenticated) {
      const loginUrl = new URL("/superadmin/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    // RBAC: If an organization user tries to enter superadmin pages, redirect them to organization portal
    if (role === "organization" || role === "org_admin" || role === "manager" || role === "member") {
      return NextResponse.redirect(new URL("/organization/dashboard", request.url));
    }
  }

  // 2. Protect /organization routes
  if (pathname.startsWith("/organization")) {
    if (!isAuthenticated) {
      const loginUrl = new URL("/superadmin/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    // Live active member status verification:
    // If the employee's status was changed to 'deactivated' on the server,
    // immediately log them out on this next request.
    if (
      sessionEmail &&
      sessionEmail.toLowerCase() !== "admin@lumeconnect.com" &&
      sessionEmail.toLowerCase() !== "admin@lumeconnect.in"
    ) {
      try {
        const { url, key } = getSupabaseEndpoint();
        if (url && !url.includes("placeholder")) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 600);

          const queryUrl = `${url}/rest/v1/organization_members?select=status&email=ilike.${encodeURIComponent(
            sessionEmail
          )}&limit=1`;

          const res = await fetch(queryUrl, {
            headers: {
              apikey: key,
              Authorization: `Bearer ${key}`,
            },
            signal: controller.signal,
          }).catch(() => null);

          clearTimeout(timeoutId);

          if (res && res.ok) {
            const rows = await res.json().catch(() => []);
            if (Array.isArray(rows) && rows.length > 0) {
              const liveStatus = rows[0]?.status;
              if (liveStatus === "deactivated") {
                return clearSessionAndRedirect(request, "account_deactivated");
              }
            }
          }
        }
      } catch {
        // Safe timeout fallback
      }
    }
  }

  // 3. If already authenticated and visiting the login page, route according to role
  if (pathname === "/superadmin/login" || pathname === "/login") {
    if (isAuthenticated) {
      if (role === "organization" || role === "org_admin" || role === "manager" || role === "member") {
        return NextResponse.redirect(new URL("/organization/dashboard", request.url));
      }
      return NextResponse.redirect(new URL("/superadmin/add-organization", request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/superadmin/:path*", "/organization/:path*", "/login"],
};

