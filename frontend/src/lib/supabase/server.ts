import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, SupabaseClient, User } from "@supabase/supabase-js";
import { Organization, OrganizationMember, UserRole } from "./types";

export const SUPER_ADMIN_EMAIL = "admin@lumeconnect.com";
export const SUPER_ADMIN_EMAILS = [
  "admin@lumeconnect.com",
  "admin@lumeconnect.in",
] as const;

export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return (SUPER_ADMIN_EMAILS as readonly string[]).includes(
    email.trim().toLowerCase()
  );
}

const DEFAULT_SUPABASE_URL = "https://ujhuxmfsvfnnmrspgkqc.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_s1_F6J0hTD6ciaDvHEYipA_SvdKhmxq";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
];

export const MAX_FILE_SIZE_BYTES = 5242880; // 5MB

export function isValidImageMimeType(mime?: string | null): boolean {
  if (!mime) return false;
  return ALLOWED_IMAGE_MIME_TYPES.includes(mime.toLowerCase().trim());
}

export function isValidImageExtension(filenameOrUrl?: string | null): boolean {
  if (!filenameOrUrl) return false;
  const clean = filenameOrUrl.split("?")[0].split("#")[0].toLowerCase();
  return (
    clean.endsWith(".png") ||
    clean.endsWith(".jpg") ||
    clean.endsWith(".jpeg") ||
    clean.endsWith(".webp") ||
    clean.startsWith("data:image/png") ||
    clean.startsWith("data:image/jpeg") ||
    clean.startsWith("data:image/webp")
  );
}

export function normalizeDomain(domain: string): string {
  const trimmed = domain.trim().toLowerCase();
  if (trimmed.startsWith("@")) {
    return trimmed;
  }
  return `@${trimmed}`;
}

function sanitizeEnvValue(value?: string): string {
  if (!value) return "";
  return value.replace(/\r/g, "").trim().replace(/^["']|["']$/g, "").trim();
}

function normalizeSupabaseUrl(url?: string): string {
  const trimmed = sanitizeEnvValue(url);
  if (!trimmed) return DEFAULT_SUPABASE_URL;
  const match = trimmed.match(/project\/([a-z0-9_-]+)/i);
  if (match && match[1]) {
    return `https://${match[1]}.supabase.co`;
  }
  return trimmed;
}

export function getSupabaseUrl(): string {
  const configured = sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (
    !configured ||
    configured.includes("your-project.supabase.co") ||
    configured.includes("placeholder.supabase.co")
  ) {
    return DEFAULT_SUPABASE_URL;
  }
  return normalizeSupabaseUrl(configured);
}

export function getSupabaseAnonKey(): string {
  const configured =
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY) ||
    sanitizeEnvValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  if (!configured || configured === "your-anon-key-here" || configured === "placeholder-key") {
    return DEFAULT_SUPABASE_ANON_KEY;
  }
  return configured;
}

export function getServiceRoleKey(): string | null {
  const key = sanitizeEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!key || key === "your-service-role-key-here" || key.includes("<")) {
    return null;
  }
  if (/\s/.test(key)) {
    console.error("[Supabase] SUPABASE_SERVICE_ROLE_KEY contains internal whitespace and is invalid.");
    return null;
  }
  return key;
}

/**
 * Server-only Supabase client with Service Role privileges.
 * Never import this module into client components.
 */
export function createSupabaseAdminClient(): SupabaseClient | null {
  const serviceRoleKey = getServiceRoleKey();
  if (!serviceRoleKey) {
    return null;
  }

  return createClient(getSupabaseUrl(), serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Server-side Supabase SSR client bound to Next.js cookies.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const cookieStore = await cookies();

  return createServerClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Safe to ignore in read-only Server Component contexts
        }
      },
    },
  });
}

export interface VerifiedSessionResult {
  user: User | null;
  role: UserRole | null;
  isSuperAdmin: boolean;
  status: 200 | 401 | 403;
  error: string | null;
}

/**
 * Verifies the caller's session directly against Supabase Auth using
 * the SSR cookie or Bearer token, and resolves real RBAC role and status.
 */
export async function verifyAuthenticatedSession(
  request?: Request
): Promise<VerifiedSessionResult> {
  const supabase = await createSupabaseServerClient();

  let bearerToken: string | undefined;
  if (request) {
    const authHeader = request.headers.get("authorization");
    if (authHeader?.toLowerCase().startsWith("bearer ")) {
      bearerToken = authHeader.slice(7).trim() || undefined;
    }
  }

  const {
    data: { user },
    error,
  } = bearerToken ? await supabase.auth.getUser(bearerToken) : await supabase.auth.getUser();

  if (error || !user || !user.email) {
    return {
      user: null,
      role: null,
      isSuperAdmin: false,
      status: 401,
      error: "Authentication required. Please sign in with a valid session.",
    };
  }

  const email = user.email.toLowerCase();
  const adminClient = createSupabaseAdminClient();
  const db = adminClient ?? supabase;

  // 1. Verify Super Admin strictly by allowlisted email + DB/metadata role
  if (isSuperAdminEmail(email)) {
    let dbSuperAdmin = false;
    let hasConflictingRole = false;

    const { data: orgRow } = await db
      .from("organizations")
      .select("role")
      .ilike("email", email)
      .maybeSingle();

    if (orgRow?.role === "super_admin") {
      dbSuperAdmin = true;
    } else if (orgRow?.role) {
      hasConflictingRole = true;
    }

    if (!dbSuperAdmin && !hasConflictingRole) {
      const { data: credRow } = await db
        .from("login_credentials")
        .select("role")
        .ilike("email", email)
        .maybeSingle();

      if (credRow?.role === "super_admin") {
        dbSuperAdmin = true;
      } else if (credRow?.role) {
        hasConflictingRole = true;
      }
    }

    const metaRole =
      (user.user_metadata?.role as string | undefined) ||
      (user.app_metadata?.role as string | undefined);

    if (dbSuperAdmin || (!hasConflictingRole && metaRole === "super_admin")) {
      return {
        user,
        role: "super_admin",
        isSuperAdmin: true,
        status: 200,
        error: null,
      };
    }
  }

  // 2. Non-super-admin users must have an active row in public.organization_members
  const member = await findOrganizationMember(db, user.id, email);
  if (!member) {
    return {
      user,
      role: null,
      isSuperAdmin: false,
      status: 403,
      error: "No active organization membership found for this account.",
    };
  }

  if (member.status === "deactivated") {
    return {
      user,
      role: member.role,
      isSuperAdmin: false,
      status: 403,
      error: "Your employee account has been deactivated. Access is revoked.",
    };
  }

  // 3. Ensure parent organization exists and is not suspended
  const { data: orgData } = await db
    .from("organizations")
    .select("status")
    .eq("id", member.organization_id)
    .maybeSingle();

  if (orgData?.status === "suspended") {
    return {
      user,
      role: member.role,
      isSuperAdmin: false,
      status: 403,
      error: "This organization has been suspended. Please contact the Super Administrator.",
    };
  }

  return {
    user,
    role: member.role,
    isSuperAdmin: false,
    status: 200,
    error: null,
  };
}

/**
 * Looks up a member in public.organization_members by auth user_id first, then email.
 */
export async function findOrganizationMember(
  db: SupabaseClient,
  userId: string,
  email: string
): Promise<OrganizationMember | null> {
  if (userId) {
    const { data: byUserId } = await db
      .from("organization_members")
      .select("*")
      .eq("user_id", userId)
      .limit(1)
      .maybeSingle();

    if (byUserId) {
      return byUserId as OrganizationMember;
    }
  }

  const { data: byEmail } = await db
    .from("organization_members")
    .select("*")
    .ilike("email", email)
    .limit(1)
    .maybeSingle();

  return (byEmail as OrganizationMember | null) ?? null;
}

/**
 * Enforces that the caller has a verified Supabase Auth session belonging to
 * admin@lumeconnect.com with role = super_admin.
 */
export async function verifySuperAdminSession(
  request?: Request
): Promise<VerifiedSessionResult> {
  const session = await verifyAuthenticatedSession(request);
  if (!session.user) {
    return session;
  }

  if (!session.isSuperAdmin) {
    return {
      user: session.user,
      role: session.role,
      isSuperAdmin: false,
      status: 403,
      error: `Forbidden: Only Super Admin (${SUPER_ADMIN_EMAILS.join(" or ")}) is authorized.`,
    };
  }

  return session;
}

export interface VerifiedOrgSessionResult {
  user: User | null;
  organizationId: string | null;
  organization: Organization | null;
  member: OrganizationMember | null;
  role: "org_admin" | "manager" | "member" | "super_admin" | null;
  isOrgAdmin: boolean;
  status: 200 | 401 | 403;
  error: string | null;
}

/**
 * Resolves the authenticated caller's organization membership and role.
 * Enforces active status check (rejects deactivated members immediately).
 */
export async function verifyOrgSession(
  request?: Request
): Promise<VerifiedOrgSessionResult> {
  const session = await verifyAuthenticatedSession(request);
  if (!session.user || !session.user.email || session.status !== 200) {
    return {
      user: null,
      organizationId: null,
      organization: null,
      member: null,
      role: null,
      isOrgAdmin: false,
      status: session.status === 200 ? 401 : session.status,
      error: session.error || "Authentication required.",
    };
  }

  const email = session.user.email.toLowerCase();
  const adminClient = createSupabaseAdminClient();
  const ssrClient = await createSupabaseServerClient();
  const db = adminClient ?? ssrClient;

  // 1. Super Admin override (allowed to manage any organization if org_id is provided)
  if (session.isSuperAdmin) {
    let targetOrgId = request?.headers.get("x-organization-id");
    if (!targetOrgId && request) {
      try {
        const url = new URL(request.url);
        targetOrgId = url.searchParams.get("organization_id");
      } catch {
        // ignore
      }
    }

    let organization: Organization | null = null;
    if (targetOrgId) {
      const { data } = await db
        .from("organizations")
        .select("*")
        .eq("id", targetOrgId)
        .maybeSingle();
      organization = data as Organization | null;
    } else {
      const { data } = await db
        .from("organizations")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      organization = data as Organization | null;
    }

    const orgId = organization?.id || targetOrgId || "superadmin-org";
    const syntheticMember: OrganizationMember = {
      id: "superadmin-member",
      organization_id: orgId,
      user_id: session.user.id,
      email,
      display_name: "Super Admin",
      job_title: "Global Administrator",
      phone: null,
      avatar_url: null,
      presence_status: "available",
      status: "active",
      role: "org_admin",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    return {
      user: session.user,
      organizationId: orgId,
      organization,
      member: syntheticMember,
      role: "super_admin",
      isOrgAdmin: true,
      status: 200,
      error: null,
    };
  }

  // 2. Query organization_members strictly — never synthesize or auto-insert org_admin
  const member = await findOrganizationMember(db, session.user.id, email);
  if (!member) {
    return {
      user: null,
      organizationId: null,
      organization: null,
      member: null,
      role: null,
      isOrgAdmin: false,
      status: 403,
      error: "No organization membership found for this account.",
    };
  }

  // Check if member is deactivated
  if (member.status === "deactivated") {
    return {
      user: null,
      organizationId: member.organization_id,
      organization: null,
      member: null,
      role: member.role,
      isOrgAdmin: false,
      status: 403,
      error: "Your employee account has been deactivated. Access is revoked.",
    };
  }

  // 3. Fetch the member's organization and verify it exists and is active
  const { data: orgData } = await db
    .from("organizations")
    .select("*")
    .eq("id", member.organization_id)
    .maybeSingle();

  const organization = (orgData as Organization | null) ?? null;
  if (!organization) {
    return {
      user: null,
      organizationId: member.organization_id,
      organization: null,
      member: null,
      role: member.role,
      isOrgAdmin: false,
      status: 403,
      error: "Organization workspace not found.",
    };
  }

  if (organization.status === "suspended") {
    return {
      user: null,
      organizationId: organization.id,
      organization,
      member: null,
      role: member.role,
      isOrgAdmin: false,
      status: 403,
      error: "This organization has been suspended. Please contact the Super Administrator.",
    };
  }

  const effectiveRole = member.role;
  const isOrgAdmin = effectiveRole === "org_admin";

  return {
    user: session.user,
    organizationId: organization.id,
    organization,
    member,
    role: effectiveRole,
    isOrgAdmin,
    status: 200,
    error: null,
  };
}

/**
 * Finds a Supabase Auth user by email (case-insensitive) via the Admin API.
 */
export async function findAuthUserByEmail(
  adminClient: SupabaseClient,
  email: string
): Promise<User | null> {
  const targetEmail = email.trim().toLowerCase();
  const perPage = 1000;
  let page = 1;

  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });

    if (error || !data?.users?.length) {
      return null;
    }

    const match = data.users.find((u) => u.email?.toLowerCase() === targetEmail);
    if (match) {
      return match;
    }

    if (data.users.length < perPage) {
      return null;
    }
    page += 1;
  }
}

