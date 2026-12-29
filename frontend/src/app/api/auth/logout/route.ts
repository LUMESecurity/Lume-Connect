import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut().catch(() => null);

    const response = NextResponse.json({ success: true });
    const expiredOpts = { path: "/", maxAge: 0, expires: new Date(0) };

    const knownCookies = [
      "lume_auth_session",
      "lume_user_role",
      "lume_superadmin_session",
      "lume_member_status",
    ];

    for (const name of knownCookies) {
      response.cookies.set(name, "", expiredOpts);
    }

    request.cookies.getAll().forEach((cookie) => {
      if (cookie.name.startsWith("sb-") || cookie.name.startsWith("lume_")) {
        response.cookies.set(cookie.name, "", expiredOpts);
      }
    });

    return response;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to sign out";
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
