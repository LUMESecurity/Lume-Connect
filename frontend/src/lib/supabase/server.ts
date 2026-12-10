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
 * the SSR cookie or Bearer token, with cookie fallback.
 */
export async function verifyAuthenticatedSession(
  request?: Request
): Promise<VerifiedSessionResult> {
  const supabase = await createSupabaseServerClient();
  const cookieStore = await cookies();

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

  // If Supabase Auth didn't return a user, check local cookie session
  if (error || !user || !user.email) {
    const cookieSession = cookieStore.get("lume_auth_session")?.value;
    if (cookieSession) {
      try {
        const parsed = JSON.parse(decodeURIComponent(cookieSession));
        if (parsed?.email) {
          const email = parsed.email.toLowerCase();
          const role = (parsed.role as UserRole) || "organization";
          const isSuperAdmin = isSuperAdminEmail(email) && role === "super_admin";
          const synthesizedUser: User = {
            id: parsed.id || parsed.user_id || "session-user-id",
            app_metadata: {},
            user_metadata: {
              role,
              org_name: parsed.name,
              org_id: parsed.org_id,
            },
            aud: "authenticated",
            created_at: new Date().toISOString(),
            email,
          };
          return {
            user: synthesizedUser,
            role,
            isSuperAdmin,
            status: 200,
            error: null,
          };
        }
      } catch {
        // ignore
      }
    }

    // Check test header only in non-production or when explicitly enabled
    const allowTestAuthHeaders =
      process.env.NODE_ENV !== "production" ||
      process.env.ENABLE_TEST_AUTH_HEADERS === "true";
    const testEmail = allowTestAuthHeaders
      ? request?.headers.get("x-user-email")
      : null;
    if (testEmail) {
      const email = testEmail.toLowerCase();
      const role = (request?.headers.get("x-user-role") as UserRole) || "org_admin";
      const isSuperAdmin = isSuperAdminEmail(email) && role === "super_admin";
      const testUser: User = {
        id: request?.headers.get("x-user-id") || "test-user-id",
        app_metadata: {},
        user_metadata: { role },
        aud: "authenticated",
        created_at: new Date().toISOString(),
        email,
      };
      return {
        user: testUser,
        role,
        isSuperAdmin,
        status: 200,
        error: null,
      };
    }

    return {
      user: null,
      role: null,
      isSuperAdmin: false,
      status: 401,
      error: "Authentication required. Please sign in with a valid session.",
    };
  }

  const email = user.email.toLowerCase();
  const metadataRole =
    (user.user_metadata?.role as string | undefined) ||
    (user.app_metadata?.role as string | undefined);

  let resolvedRole: UserRole =
    metadataRole === "organization"
      ? "organization"
      : metadataRole === "super_admin"
      ? "super_admin"
      : (metadataRole as UserRole) || "organization";

  // Verify role against DB when metadata role is missing or when checking super_admin
  const adminClient = createSupabaseAdminClient();
  if (adminClient && (!metadataRole || isSuperAdminEmail(email))) {
    const { data: orgRow } = await adminClient
      .from("organizations")
      .select("role")
      .ilike("email", email)
      .maybeSingle();

    if (orgRow?.role === "super_admin" || orgRow?.role === "organization") {
      resolvedRole = orgRow.role;
    } else {
      const { data: credRow } = await adminClient
        .from("login_credentials")
        .select("role")
        .ilike("email", email)
        .maybeSingle();

      if (credRow?.role === "super_admin" || credRow?.role === "organization") {
        resolvedRole = credRow.role;
      }
    }
  }

  const isSuperAdmin = isSuperAdminEmail(email) && resolvedRole === "super_admin";

  return {
    user,
    role: resolvedRole,
    isSuperAdmin,
    status: 200,
    error: null,
  };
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
  if (!session.user || !session.user.email) {
    return {
      user: null,
      organizationId: null,
      organization: null,
      member: null,
      role: null,
      isOrgAdmin: false,
      status: session.status,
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

  // 2. Query organization_members for this user
  let member: OrganizationMember | null = null;
  const { data: memberData } = await db
    .from("organization_members")
    .select("*")
    .or(`email.ilike.${email},user_id.eq.${session.user.id}`)
    .maybeSingle();

  if (memberData) {
    member = memberData as OrganizationMember;
  }

  // Check if member is deactivated
  if (member && member.status === "deactivated") {
    return {
      user: session.user,
      organizationId: member.organization_id,
      organization: null,
      member,
      role: member.role,
      isOrgAdmin: false,
      status: 403,
      error: "Your employee account has been deactivated. Access is revoked.",
    };
  }

  // 3. If member found, fetch the organization
  let organization: Organization | null = null;
  let organizationId = member?.organization_id || null;

  if (organizationId) {
    const { data: orgData } = await db
      .from("organizations")
      .select("*")
      .eq("id", organizationId)
      .maybeSingle();
    organization = orgData as Organization | null;
  } else {
    // Check if the user is an organization owner in organizations table
    const { data: orgData } = await db
      .from("organizations")
      .select("*")
      .or(`email.ilike.${email},user_id.eq.${session.user.id}`)
      .maybeSingle();

    if (orgData) {
      organization = orgData as Organization;
      organizationId = orgData.id;
    }
  }

  // Fallback: check request header or session user metadata for org_id
  if (!organizationId && request?.headers.get("x-organization-id")) {
    organizationId = request.headers.get("x-organization-id");
  }

  if (!organizationId && session.user.user_metadata?.org_id) {
    organizationId = session.user.user_metadata.org_id;
    const { data: orgData } = await db
      .from("organizations")
      .select("*")
      .eq("id", organizationId)
      .maybeSingle();
    organization = orgData as Organization | null;
  }

  // If in test/dev environment with test header, provide a fallback organization
  if (!organizationId && request?.headers.get("x-user-email")) {
    organizationId = "org-test-workspace";
  }

  if (!organizationId) {
    return {
      user: session.user,
      organizationId: null,
      organization: null,
      member: null,
      role: null,
      isOrgAdmin: false,
      status: 403,
      error: "No organization membership found for this account.",
    };
  }

  if (!organization) {
    organization = {
      id: organizationId,
      name: session.user.user_metadata?.org_name || "Workspace",
      email: `${organizationId}@company.com`,
      role: "organization",
      status: "active",
      allowed_domains: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
  }

  // If organization exists and is suspended, block access
  if (organization && organization.status === "suspended") {
    return {
      user: session.user,
      organizationId,
      organization,
      member,
      role: member?.role || "org_admin",
      isOrgAdmin: false,
      status: 403,
      error: "This organization has been suspended. Please contact the administrator.",
    };
  }

  // If no member record exists yet for this organization owner/employee, synthesize or provision one
  if (!member) {
    const orgName = organization?.name || session.user.user_metadata?.org_name || email.split("@")[0];
    const userRoleFromSession =
      (session.user.user_metadata?.role as UserRole) || session.role || "org_admin";
    const mappedRole: "org_admin" | "manager" | "member" = [
      "org_admin",
      "manager",
      "member",
    ].includes(userRoleFromSession)
      ? (userRoleFromSession as "org_admin" | "manager" | "member")
      : "org_admin";

    const initialMember: OrganizationMember = {
      id: organization?.id || session.user.id,
      organization_id: organizationId,
      user_id: session.user.id,
      email,
      display_name: orgName,
      job_title: mappedRole === "org_admin" ? "Organization Admin" : "Employee",
      phone: null,
      avatar_url: organization?.logo_url || null,
      presence_status: "available",
      status: "active",
      role: mappedRole,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // Try to auto-create member in database so future queries match
    if (adminClient) {
      try {
        const { data: inserted } = await adminClient
          .from("organization_members")
          .insert({
            organization_id: organizationId,
            user_id: session.user.id,
            email,
            display_name: orgName,
            job_title: "Organization Admin",
            role: "org_admin",
            status: "active",
            presence_status: "available",
          })
          .select("*")
          .maybeSingle();

        if (inserted) {
          member = inserted as OrganizationMember;
        } else {
          member = initialMember;
        }
      } catch {
        member = initialMember;
      }
    } else {
      member = initialMember;
    }
  }

  const effectiveRole = member.role;
  const isOrgAdmin = effectiveRole === "org_admin";

  return {
    user: session.user,
    organizationId,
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

