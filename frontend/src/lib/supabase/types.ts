export type UserRole =
  | "super_admin"
  | "organization"
  | "org_admin"
  | "manager"
  | "member";

export type OrganizationStatus = "active" | "suspended";
export type PresenceStatus = "available" | "busy" | "in_meeting" | "offline";
export type MemberStatus = "active" | "invited" | "deactivated";
export type WorkspaceTheme = "light" | "dark";
export type WorkspaceNavId =
  | "activity"
  | "chat"
  | "meet"
  | "calendar"
  | "tasks"
  | "files"
  | "settings";

export interface Organization {
  id: string;
  name: string;
  email: string;
  password?: string;
  role: UserRole;
  status?: OrganizationStatus;
  user_id?: string;
  logo_url?: string;
  allowed_domains?: string[];
  created_at: string;
  updated_at?: string;
}

export interface OrganizationMember {
  id: string;
  organization_id: string;
  user_id?: string | null;
  email: string;
  display_name?: string | null;
  job_title?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
  presence_status: PresenceStatus;
  status: MemberStatus;
  role: "org_admin" | "manager" | "member";
  created_at: string;
  updated_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  status?: OrganizationStatus | MemberStatus;
  name?: string;
  org_id?: string;
  member_id?: string;
  display_name?: string;
  job_title?: string;
  phone?: string;
  avatar_url?: string;
  presence_status?: PresenceStatus;
}

export interface WorkspaceMemberPresence {
  userId: string;
  organizationId: string;
  name: string;
  email: string;
  role: UserRole;
  status: PresenceStatus;
  lastSeenAt: string;
  activeTabs?: number;
  isCurrentUser?: boolean;
}

// Backwards compatibility alias
export type SuperAdminUser = AuthUser;

