export type UserRole = "super_admin" | "organization" | "org_admin" | "manager" | "member";
export type OrganizationStatus = "active" | "suspended";
export type PresenceStatus = "available" | "busy" | "in_meeting" | "offline";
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
  created_at: string;
  updated_at?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  status?: OrganizationStatus;
  name?: string;
  org_id?: string;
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
