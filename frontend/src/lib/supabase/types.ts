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

/* =========================================================================
   Ticket 1.1.6: Organization Tasks (Kanban) & Real-Time Chat Types
   ========================================================================= */

export type OrgTaskStatus =
  | "not_started"
  | "todo"
  | "in_progress"
  | "in_review"
  | "completed";

export type OrgTaskPriority = "Low" | "Medium" | "High";

export interface OrgTaskSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface OrganizationTask {
  id: string;
  organization_id: string;
  ticket_code?: string | null;
  title: string;
  description?: string | null;
  status: OrgTaskStatus;
  priority: OrgTaskPriority;
  assignee_id?: string | null;
  assignee_name?: string | null;
  due_date?: string | null;
  position: number;
  subtasks: OrgTaskSubtask[];
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export type ChatChannelType = "group" | "direct";

export interface ChatChannel {
  id: string;
  organization_id: string;
  name?: string | null;
  description?: string | null;
  type: ChatChannelType;
  direct_key?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  member_ids?: string[];
  member_count?: number;
  unread_count?: number;
  peer_member?: OrganizationMember | null;
  last_message_preview?: string | null;
  last_message_at?: string | null;
}

export interface ChatChannelMember {
  id: string;
  channel_id: string;
  member_id: string;
  role: string;
  joined_at: string;
}

export interface ChatReactionSummary {
  emoji: string;
  count: number;
  member_ids: string[];
  reacted_by_me: boolean;
}

export interface ChatReplyPreview {
  id: string;
  sender_id?: string | null;
  sender_name?: string | null;
  content: string;
  deleted_at?: string | null;
}

export interface ChatMessage {
  id: string;
  channel_id: string;
  organization_id: string;
  sender_id?: string | null;
  sender_name?: string | null;
  sender_avatar?: string | null;
  content: string;
  reply_to_id?: string | null;
  reply_to?: ChatReplyPreview | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  created_at: string;
  reactions?: ChatReactionSummary[];
}

export interface ChatReadReceipt {
  channel_id: string;
  member_id: string;
  last_read_message_id?: string | null;
  last_read_at: string;
}

export interface ChatTeammate extends OrganizationMember {
  online_status: "online" | "away" | "offline";
  last_seen_at?: string | null;
}

/* =========================================================================
   Ticket 1.1.10: Shared Organization Calendar & Meeting Scheduling Types
   ========================================================================= */

export type CalendarEventStatus = "scheduled" | "cancelled";
export type CalendarAttendeeRsvpStatus =
  | "pending"
  | "accepted"
  | "declined"
  | "tentative";
export type CalendarViewMode = "month" | "week" | "day" | "agenda";

export interface OrganizationEventAttendee {
  id: string;
  event_id: string;
  organization_id: string;
  user_id: string;
  rsvp_status: CalendarAttendeeRsvpStatus;
  updated_at: string;
  member?: Pick<
    OrganizationMember,
    "id" | "email" | "display_name" | "avatar_url" | "job_title" | "presence_status" | "status"
  > | null;
}

export interface OrganizationEventReminder {
  id: string;
  event_id: string;
  organization_id: string;
  user_id: string;
  remind_at: string;
  minutes_before: number;
  dismissed_at?: string | null;
  snoozed_until?: string | null;
  event?: Pick<
    OrganizationEvent,
    "id" | "title" | "start_at" | "end_at" | "is_all_day" | "meeting_url" | "status"
  > | null;
}

export interface OrganizationEvent {
  id: string;
  organization_id: string;
  created_by?: string | null;
  title: string;
  description?: string | null;
  start_at: string;
  end_at: string;
  is_all_day: boolean;
  meeting_url?: string | null;
  status: CalendarEventStatus;
  created_at: string;
  updated_at: string;
  attendees?: OrganizationEventAttendee[];
  my_rsvp_status?: CalendarAttendeeRsvpStatus | null;
  my_reminders?: OrganizationEventReminder[];
  creator?: Pick<
    OrganizationMember,
    "id" | "email" | "display_name" | "avatar_url"
  > | null;
}

/* =========================================================================
   Ticket 1.11: Real-Time Workspace Notifications & Activity Feed Types
   ========================================================================= */

export type NotificationType =
  | "message"
  | "mention"
  | "meeting_invite"
  | "meeting_reminder"
  | "task_assigned";

export interface OrganizationNotification {
  id: string;
  organization_id: string;
  recipient_id: string;
  actor_id?: string | null;
  type: NotificationType;
  title: string;
  body?: string | null;
  link_url?: string | null;
  reference_id?: string | null;
  read_at?: string | null;
  created_at: string;
  actor_name?: string | null;
  actor_avatar?: string | null;
}

/* =========================================================================
   Instant Video Calls & Scheduled Jitsi Meetings Types
   ========================================================================= */

export type OrganizationMeetingType = "instant" | "scheduled";
export type OrganizationMeetingStatus = "scheduled" | "live" | "ended";

export interface OrganizationMeetingParticipant {
  id: string;
  meeting_id: string;
  organization_id: string;
  member_id: string;
  joined_at: string;
  left_at?: string | null;
  is_muted: boolean;
  is_camera_off: boolean;
  is_screen_sharing: boolean;
  member?: Pick<
    OrganizationMember,
    "id" | "email" | "display_name" | "avatar_url" | "job_title" | "presence_status" | "status"
  > | null;
}

export interface OrganizationMeeting {
  id: string;
  organization_id: string;
  event_id?: string | null;
  channel_id?: string | null;
  title: string;
  room_name: string;
  meeting_url: string;
  meeting_type: OrganizationMeetingType;
  status: OrganizationMeetingStatus;
  created_by?: string | null;
  started_at: string;
  ended_at?: string | null;
  created_at: string;
  updated_at: string;
  participants?: OrganizationMeetingParticipant[];
  active_participant_count?: number;
  creator?: Pick<
    OrganizationMember,
    "id" | "email" | "display_name" | "avatar_url"
  > | null;
}


