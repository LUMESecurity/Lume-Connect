import { NextResponse } from "next/server";
import { SupabaseClient } from "@supabase/supabase-js";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  verifyOrgSession,
  VerifiedOrgSessionResult,
} from "./server";
import { OrganizationMember } from "./types";

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isMissingTableError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message || "").toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

export function missingTableResponse(tableName: string) {
  return NextResponse.json(
    {
      error: `Database table "${tableName}" is not initialized yet. Run the latest supabase/schema.sql in your Supabase SQL Editor.`,
      tableMissing: true,
      table: tableName,
    },
    { status: 503 }
  );
}

export interface OrgApiContext {
  session: VerifiedOrgSessionResult;
  db: SupabaseClient;
  adminClient: SupabaseClient | null;
  organizationId: string;
  currentMember: OrganizationMember;
}

/**
 * Verifies the organization session, ensures a valid persisted
 * `organization_members` row exists for FK operations, and returns a
 * service-role-preferred Supabase client.
 */
export async function requireOrgApiContext(
  request: Request
): Promise<{ ctx: OrgApiContext | null; errorResponse: NextResponse | null }> {
  const session = await verifyOrgSession(request);
  if (!session.user || !session.organizationId || session.status !== 200) {
    return {
      ctx: null,
      errorResponse: NextResponse.json(
        { error: session.error || "Authentication required." },
        { status: session.status || 401 }
      ),
    };
  }

  const adminClient = createSupabaseAdminClient();
  const ssrClient = await createSupabaseServerClient();
  const db = adminClient ?? ssrClient;
  const organizationId = session.organizationId;

  if (!UUID_REGEX.test(organizationId)) {
    return {
      ctx: null,
      errorResponse: NextResponse.json(
        {
          error:
            "No persisted organization found in Supabase for this session.",
        },
        { status: 400 }
      ),
    };
  }

  let currentMember: OrganizationMember | null = null;
  const candidateMember = session.member;

  if (candidateMember && UUID_REGEX.test(candidateMember.id)) {
    const { data: existingById } = await db
      .from("organization_members")
      .select("*")
      .eq("id", candidateMember.id)
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (existingById) {
      currentMember = existingById as OrganizationMember;
    }
  }

  if (!currentMember) {
    const email = (candidateMember?.email || session.user.email || "")
      .trim()
      .toLowerCase();

    if (email) {
      const { data: found } = await db
        .from("organization_members")
        .select("*")
        .eq("organization_id", organizationId)
        .ilike("email", email)
        .maybeSingle();

      if (found) {
        currentMember = found as OrganizationMember;
      }
    }
  }

  if (!currentMember || currentMember.status === "deactivated") {
    return {
      ctx: null,
      errorResponse: NextResponse.json(
        {
          error:
            currentMember?.status === "deactivated"
              ? "Your employee account has been deactivated. Access is revoked."
              : "Unable to resolve organization member profile.",
        },
        { status: 403 }
      ),
    };
  }

  return {
    ctx: {
      session,
      db,
      adminClient,
      organizationId,
      currentMember,
    },
    errorResponse: null,
  };
}
