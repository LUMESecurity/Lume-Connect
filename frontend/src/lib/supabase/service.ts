import { createClient, isSupabaseConfigured } from "./client";
import { AuthUser, Organization } from "./types";

const LOCAL_STORAGE_ORGS_KEY = "lume_mock_organizations";

function withTimeout<T>(promise: Promise<T>, ms = 4000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error("Network timeout")), ms)
    ),
  ]);
}

/**
 * Clears all sb-* and lume_* cookies, localStorage keys, and sessionStorage on sign-out
 * or session revocation.
 */
export function clearClientAuthState(): void {
  if (typeof window === "undefined") return;

  try {
    const knownCookies = [
      "lume_auth_session",
      "lume_user_role",
      "lume_superadmin_session",
      "lume_member_status",
    ];

    const existingCookies = document.cookie
      ? document.cookie
          .split(";")
          .map((c) => c.trim().split("=")[0])
          .filter(Boolean)
      : [];

    const toDelete = new Set<string>(knownCookies);
    for (const name of existingCookies) {
      if (name.startsWith("sb-") || name.startsWith("lume_")) {
        toDelete.add(name);
      }
    }

    const hostname = window.location.hostname;
    const expireSuffix = "path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax";

    toDelete.forEach((name) => {
      document.cookie = `${name}=; ${expireSuffix}`;
      if (hostname && hostname !== "localhost") {
        document.cookie = `${name}=; domain=${hostname}; ${expireSuffix}`;
      }
    });
  } catch {
    // ignore cookie cleanup errors
  }

  try {
    window.localStorage.clear();
  } catch {
    // ignore storage access errors
  }

  try {
    window.sessionStorage.clear();
  } catch {
    // ignore storage access errors
  }
}

/**
 * Universal Login for super_admin, org_admin, manager, and member via /api/auth/login.
 */
export async function loginUser(
  email: string,
  password: string
): Promise<{
  user: AuthUser | null;
  error: string | null;
  redirectUrl: string;
  status?: number;
}> {
  const trimmedEmail = email.trim();

  if (!trimmedEmail || !password) {
    return {
      user: null,
      error: "Please enter both Email and Password.",
      redirectUrl: "",
    };
  }

  if (password.length < 6) {
    return {
      user: null,
      error: "Password must be at least 6 characters.",
      redirectUrl: "",
    };
  }

  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: trimmedEmail, password }),
    });

    const json = await res.json().catch(() => ({}));

    if (res.ok && json.success && json.user) {
      const authUser = json.user as AuthUser;
      const defaultRedirect =
        authUser.role === "super_admin"
          ? "/superadmin/add-organization"
          : "/organization/dashboard";

      return {
        user: authUser,
        error: null,
        redirectUrl: json.redirectUrl || defaultRedirect,
        status: res.status,
      };
    }

    if (res.status === 403) {
      clearClientAuthState();
    }

    return {
      user: null,
      error: json.error || "Invalid email or password.",
      redirectUrl: "",
      status: res.status,
    };
  } catch (apiErr) {
    console.warn("[loginUser] API login route exception:", apiErr);
    return {
      user: null,
      error: "Unable to reach authentication server. Please try again.",
      redirectUrl: "",
    };
  }
}

export async function loginSuperAdmin(email: string, password: string) {
  const res = await loginUser(email, password);
  return {
    user: res.user,
    error: res.error,
    isDemoMode: false,
  };
}

/**
 * Triggers Supabase password recovery email pointing to /auth/reset-password.
 */
export async function requestPasswordReset(
  email: string
): Promise<{ error: string | null }> {
  const trimmedEmail = email.trim().toLowerCase();
  if (!trimmedEmail) {
    return { error: "Please enter your email address." };
  }

  if (!isSupabaseConfigured()) {
    return { error: "Authentication service is not configured." };
  }

  try {
    const supabase = createClient();
    const redirectTo =
      typeof window !== "undefined"
        ? `${window.location.origin}/auth/reset-password`
        : undefined;

    const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
      redirectTo,
    });

    if (error) {
      return { error: error.message };
    }

    return { error: null };
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to send password reset email.";
    return { error: msg };
  }
}

/**
 * Updates the currently authenticated recovery user's password via Supabase Auth.
 */
export async function updateUserPassword(
  newPassword: string
): Promise<{ error: string | null }> {
  if (!newPassword || newPassword.length < 6) {
    return { error: "Password must be at least 6 characters long." };
  }

  if (!isSupabaseConfigured()) {
    return { error: "Authentication service is not configured." };
  }

  try {
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      return { error: error.message };
    }

    return { error: null };
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to update password.";
    return { error: msg };
  }
}

export async function logoutUser(): Promise<void> {
  try {
    await withTimeout(fetch("/api/auth/logout", { method: "POST" }), 2500).catch(
      () => null
    );
  } catch {
    // ignore
  }

  if (isSupabaseConfigured()) {
    try {
      const supabase = createClient();
      await withTimeout(supabase.auth.signOut(), 2000).catch(() => null);
    } catch {
      // ignore
    }
  }

  clearClientAuthState();
}

export const logoutSuperAdmin = logoutUser;

export async function getVerifiedSession(): Promise<{
  authenticated: boolean;
  isVerifiedSuperAdmin: boolean;
  user: AuthUser | null;
  status?: number;
  error?: string | null;
  redirectUrl?: string;
}> {
  try {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));

    if (res.status === 403) {
      clearClientAuthState();
      return {
        authenticated: false,
        isVerifiedSuperAdmin: false,
        user: null,
        status: 403,
        error: json?.error || "Access revoked.",
      };
    }

    if (!res.ok) {
      return {
        authenticated: false,
        isVerifiedSuperAdmin: false,
        user: null,
        status: res.status,
        error: json?.error || null,
      };
    }

    return {
      authenticated: Boolean(json.authenticated),
      isVerifiedSuperAdmin: Boolean(json.isVerifiedSuperAdmin),
      user: (json.user as AuthUser | null) ?? null,
      status: res.status,
      error: null,
      redirectUrl: json.redirectUrl,
    };
  } catch {
    return { authenticated: false, isVerifiedSuperAdmin: false, user: null };
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const session = await getVerifiedSession();
  return session.authenticated ? session.user : null;
}

export const getCurrentAdmin = getCurrentUser;

/**
 * Super Admin adds an organization with Name, Email, and Password
 */
export async function addOrganization(
  name: string,
  email: string,
  password?: string
): Promise<{
  data: Organization | null;
  error: string | null;
}> {
  const trimmedName = name.trim();
  const trimmedEmail = email.trim();
  const orgPassword = password?.trim() || "OrgPass123!";

  if (!trimmedName) {
    return { data: null, error: "Organization Name is required" };
  }
  if (!trimmedEmail) {
    return { data: null, error: "Organization Email is required" };
  }
  if (!orgPassword || orgPassword.length < 6) {
    return { data: null, error: "Password must be at least 6 characters" };
  }

  try {
    const res = await fetch("/api/organizations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: trimmedName,
        email: trimmedEmail,
        password: orgPassword,
      }),
    });

    const json = await res.json().catch(() => null);
    if (res.ok && json?.data) {
      const savedOrg = json.data as Organization;
      storeLocalOrganization(savedOrg);
      return { data: savedOrg, error: null };
    }

    return {
      data: null,
      error:
        json?.error ||
        `Failed to save organization to database (HTTP ${res.status}).`,
    };
  } catch (apiErr) {
    const msg =
      apiErr instanceof Error
        ? apiErr.message
        : "Network error saving organization to database.";
    return { data: null, error: msg };
  }
}

/**
 * Super Admin deletes a tenant organization via the server-verified DELETE endpoint.
 */
export async function deleteOrganization(id: string): Promise<{
  success: boolean;
  error: string | null;
}> {
  const orgId = id?.trim();
  if (!orgId) {
    return { success: false, error: "Organization ID is required." };
  }

  try {
    const res = await fetch(`/api/organizations/${encodeURIComponent(orgId)}`, {
      method: "DELETE",
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      return {
        success: false,
        error: json.error || `Failed to delete organization (HTTP ${res.status}).`,
      };
    }

    removeLocalOrganization(orgId, json.email);
    return { success: true, error: null };
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Network error deleting organization.";
    return { success: false, error: msg };
  }
}

function removeLocalOrganization(id: string, email?: string) {
  if (typeof window !== "undefined") {
    const existing = getStoredOrganizations();
    const targetEmail = email?.trim().toLowerCase();
    const updated = existing.filter(
      (o) => o.id !== id && (!targetEmail || o.email.toLowerCase() !== targetEmail)
    );
    localStorage.setItem(LOCAL_STORAGE_ORGS_KEY, JSON.stringify(updated));
  }
}

function storeLocalOrganization(newOrg: Organization) {
  if (typeof window !== "undefined") {
    const existing = getStoredOrganizations();
    const filtered = existing.filter(
      (o) => o.id !== newOrg.id && o.email !== newOrg.email
    );
    const updated = [newOrg, ...filtered];
    localStorage.setItem(LOCAL_STORAGE_ORGS_KEY, JSON.stringify(updated));
  }
}

export async function listOrganizations(): Promise<Organization[]> {
  const res = await fetch("/api/organizations", { cache: "no-store" });
  const json = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(
      json?.error || `Failed to load organizations directory (HTTP ${res.status}).`
    );
  }

  if (Array.isArray(json?.data)) {
    return json.data as Organization[];
  }

  return [];
}

function getStoredOrganizations(): Organization[] {
  if (typeof window === "undefined") return [];
  const raw = localStorage.getItem(LOCAL_STORAGE_ORGS_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}
