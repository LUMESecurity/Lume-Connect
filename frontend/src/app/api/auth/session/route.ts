import { NextRequest, NextResponse } from "next/server";
import {
  createSupabaseServerClient,
  verifyAuthenticatedSession,
  verifyOrgSession,
} from "@/lib/supabase/server";

function clearAuthCookies(response: NextResponse, request: NextRequest) {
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
    if (c.name.startsWith("sb-") || c.name.startsWith("lume_")) {
      response.cookies.set(c.name, "", expiredOpts);
    }
  });
}

export async function GET(request: NextRequest) {
  try {
    const session = await verifyAuthenticatedSession(request);

    if (session.status === 401 || !session.user) {
      const res = NextResponse.json(
        {
          authenticated: false,
          user: null,
          isVerifiedSuperAdmin: false,
          error: session.error || "Authentication required.",
        },
        { status: 401 }
      );
      return res;
    }

    if (session.status === 403 || !session.role) {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut().catch(() => null);
      const res = NextResponse.json(
        {
          authenticated: false,
          user: null,
          isVerifiedSuperAdmin: false,
          error: session.error || "Access revoked.",
        },
        { status: 403 }
      );
      clearAuthCookies(res, request);
      return res;
    }

    if (session.isSuperAdmin) {
      return NextResponse.json(
        {
          authenticated: true,
          isVerifiedSuperAdmin: true,
          redirectUrl: "/superadmin/add-organization",
          user: {
            id: session.user.id,
            email: session.user.email || "",
            role: "super_admin",
            name:
              (session.user.user_metadata?.org_name as string | undefined) ||
              "Lume Connect Super Admin",
          },
        },
        { status: 200 }
      );
    }

    const orgSession = await verifyOrgSession(request);
    if (
      orgSession.status !== 200 ||
      !orgSession.member ||
      !orgSession.organization
    ) {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut().catch(() => null);
      const res = NextResponse.json(
        {
          authenticated: false,
          user: null,
          isVerifiedSuperAdmin: false,
          error: orgSession.error || "No active organization membership found.",
        },
        { status: orgSession.status === 401 ? 401 : 403 }
      );
      clearAuthCookies(res, request);
      return res;
    }

    return NextResponse.json(
      {
        authenticated: true,
        isVerifiedSuperAdmin: false,
        redirectUrl: "/organization/dashboard",
        user: {
          id: session.user.id,
          email: orgSession.member.email,
          role: orgSession.member.role,
          status: orgSession.member.status,
          name: orgSession.organization.name,
          org_id: orgSession.organization.id,
          member_id: orgSession.member.id,
          display_name:
            orgSession.member.display_name || orgSession.organization.name,
          job_title: orgSession.member.job_title ?? undefined,
          phone: orgSession.member.phone ?? undefined,
          avatar_url: orgSession.member.avatar_url ?? undefined,
          presence_status: orgSession.member.presence_status,
        },
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to verify session";
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        isVerifiedSuperAdmin: false,
        error: msg,
      },
      { status: 500 }
    );
  }
}
