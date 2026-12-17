"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { getCurrentUser, getVerifiedSession } from "@/lib/supabase/service";
import { useWorkspacePresence } from "@/lib/supabase/presence";
import {
  AuthUser,
  PresenceStatus,
  WorkspaceNavId,
} from "@/lib/supabase/types";
import {
  PRESENCE_STATUS_CONFIG,
  PresenceBadge,
} from "@/components/PresenceBadge";
import {
  Activity,
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  CheckCircle2,
  CheckSquare,
  CreditCard,
  FolderOpen,
  KeyRound,
  Mail,
  MessageSquare,
  Radio,
  Settings,
  Shield,
  ShieldCheck,
  User,
  Users,
  Video,
} from "lucide-react";

const SECTION_META: Record<
  WorkspaceNavId,
  {
    title: string;
    subtitle: string;
    badge: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  activity: {
    title: "Workspace Activity",
    subtitle:
      "Live organization overview, teammate availability, and tenant security status.",
    badge: "Activity Feed",
    icon: Bell,
  },
  chat: {
    title: "Team & Direct Chat",
    subtitle:
      "Real-time messaging channels and 1-on-1 conversations with live presence indicators.",
    badge: "Chat Workspace",
    icon: MessageSquare,
  },
  meet: {
    title: "Video Meetings",
    subtitle:
      "Launch instant Jitsi meetings and see which teammates are currently In a Meeting.",
    badge: "Meet Now",
    icon: Video,
  },
  calendar: {
    title: "Organization Calendar",
    subtitle:
      "Shared team schedules, upcoming syncs, and availability coordination.",
    badge: "Schedule",
    icon: Calendar,
  },
  tasks: {
    title: "Kanban Task Board",
    subtitle:
      "Track team deliverables across Not Started, To Do, In Progress, In Review, and Completed.",
    badge: "Tasks",
    icon: CheckSquare,
  },
  files: {
    title: "Shared Files Hub",
    subtitle:
      "Centralized document storage isolated to your organization tenant.",
    badge: "Files",
    icon: FolderOpen,
  },
  settings: {
    title: "Organization Settings",
    subtitle:
      "Workspace profile, member directory, RBAC policies, and tenant configuration.",
    badge: "Settings",
    icon: Settings,
  },
};

const QUICK_STATUSES: PresenceStatus[] = [
  "available",
  "busy",
  "in_meeting",
  "offline",
];

function isValidNavId(val: string | null): val is WorkspaceNavId {
  return (
    val === "activity" ||
    val === "chat" ||
    val === "meet" ||
    val === "calendar" ||
    val === "tasks" ||
    val === "files" ||
    val === "settings"
  );
}

function DashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewParam = searchParams.get("view");
  const activeView: WorkspaceNavId = isValidNavId(viewParam)
    ? viewParam
    : "activity";

  useEffect(() => {
    if (viewParam === "calendar") {
      router.replace("/organization/calendar");
    } else if (viewParam === "activity") {
      router.replace("/organization/activity");
    } else if (viewParam === "meet") {
      router.replace("/organization/meet");
    }
  }, [viewParam, router]);

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const {
    members,
    currentStatus,
    setPresenceStatus,
    isConnected,
    activeTabCount,
    orgId,
  } = useWorkspacePresence();

  useEffect(() => {
    let active = true;
    async function loadUser() {
      const [verified, localUser] = await Promise.all([
        getVerifiedSession(),
        getCurrentUser(),
      ]);
      if (active) {
        setCurrentUser(verified.user ?? localUser);
      }
    }
    void loadUser();
    return () => {
      active = false;
    };
  }, []);

  const section = SECTION_META[activeView];
  const SectionIcon = section.icon;

  const isOrgAdmin =
    currentUser?.role === "org_admin" ||
    currentUser?.role === "organization" ||
    currentUser?.role === "super_admin";

  const statusCounts = QUICK_STATUSES.reduce<Record<PresenceStatus, number>>(
    (acc, status) => {
      acc[status] = members.filter((m) => m.status === status).length;
      return acc;
    },
    { available: 0, busy: 0, in_meeting: 0, offline: 0 }
  );

  return (
    <div className="space-y-6">
      {/* Welcome Hero Banner */}
      <div className="bg-[#243354] border border-[#243354] text-[#F8FAFC] dark:bg-[#D9B68F] dark:border-[#C59B6D] dark:text-[#0F172A] rounded-2xl p-6 sm:p-8 relative overflow-hidden shadow-lg shadow-[#0F172A]/15">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-72 h-72 rounded-full bg-[#D9B68F]/15 dark:bg-[#243354]/10 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-white/10 text-[#F8FAFC] border border-white/15 dark:bg-[#243354]/10 dark:text-[#243354] dark:border-[#243354]/20">
              <ShieldCheck className="w-3.5 h-3.5 text-[#D9B68F] dark:text-[#243354]" />
              <span>RBAC Verified &bull; {section.badge}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {activeView === "activity"
                ? `Welcome, ${currentUser?.display_name || currentUser?.name || "Organization"}!`
                : section.title}
            </h1>
            <p className="text-sm text-[#CBD5E1] dark:text-[#243354]/85 leading-relaxed">
              {section.subtitle}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-2 flex-shrink-0">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/15 border border-white/20 text-[#F8FAFC] dark:bg-[#243354]/10 dark:border-[#243354]/20 dark:text-[#243354] text-xs font-semibold">
              <Radio
                className={`w-3.5 h-3.5 ${
                  isConnected
                    ? "text-[#22C55E] dark:text-[#15803D]"
                    : "text-[#CBD5E1] dark:text-[#243354]"
                }`}
              />
              <span>
                {isConnected ? "Realtime Live" : "Connecting Presence"}
              </span>
              <span className="text-[10px] opacity-80">
                ({activeTabCount} tab{activeTabCount === 1 ? "" : "s"})
              </span>
            </div>
            <PresenceBadge status={currentStatus} variant="pill" />
          </div>
        </div>
      </div>

      {/* Quick Action Navigation Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <Link
          href="/organization/activity"
          className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#0057FF] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA] group-hover:bg-[#0057FF] group-hover:text-white flex items-center justify-center transition-colors">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#0057FF] dark:group-hover:text-[#60A5FA] transition-colors">
                Activity &amp; Notifications
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                Mentions, invites &amp; task alerts
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0057FF] group-hover:translate-x-1 transition-all" />
        </Link>
        <Link
          href="/organization/profile"
          className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#D9B68F] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] group-hover:bg-[#243354] group-hover:text-[#D9B68F] flex items-center justify-center transition-colors">
              <User className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#243354] dark:group-hover:text-[#D9B68F] transition-colors">
                My Profile & Presence
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                Photo, title, contact & status
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#D9B68F] group-hover:translate-x-1 transition-all" />
        </Link>

        {isOrgAdmin ? (
          <Link
            href="/organization/settings"
            className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#D9B68F] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] group-hover:bg-[#243354] group-hover:text-[#D9B68F] flex items-center justify-center transition-colors">
                <Settings className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#243354] dark:group-hover:text-[#D9B68F] transition-colors">
                  Workspace Settings
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                  Branding, domains &amp; members
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#D9B68F] group-hover:translate-x-1 transition-all" />
          </Link>
        ) : (
          <div className="bg-[var(--bg-surface)]/60 rounded-2xl border border-[var(--border-subtle)] p-5 flex items-center justify-between opacity-60">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500 flex items-center justify-center">
                <Settings className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#64748B]">
                  Workspace Settings
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  Org Admin access required
                </p>
              </div>
            </div>
          </div>
        )}

        {isOrgAdmin && (
          <Link
            href="/organization/settings/billing"
            className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#D9B68F] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] group-hover:bg-[#243354] group-hover:text-[#D9B68F] flex items-center justify-center transition-colors">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#243354] dark:group-hover:text-[#D9B68F] transition-colors">
                  Subscription &amp; Billing
                </h3>
                <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                  Plans, seat limits &amp; invoices
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#D9B68F] group-hover:translate-x-1 transition-all" />
          </Link>
        )}

        <Link
          href="/organization/tasks"
          className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#D9B68F] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#D9B68F]/25 text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] group-hover:bg-[#D9B68F] group-hover:text-[#243354] flex items-center justify-center transition-colors">
              <CheckSquare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#243354] dark:group-hover:text-[#D9B68F] transition-colors">
                Sprint Kanban Board
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                Interactive task board &amp; drawer
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#D9B68F] group-hover:translate-x-1 transition-all" />
        </Link>

        <Link
          href="/organization/chat"
          className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#D9B68F] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] group-hover:bg-[#243354] group-hover:text-[#D9B68F] flex items-center justify-center transition-colors">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#243354] dark:group-hover:text-[#D9B68F] transition-colors">
                Team &amp; Direct Chat
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                Channels, DMs &amp; live typing
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#D9B68F] group-hover:translate-x-1 transition-all" />
        </Link>

        <Link
          href="/organization/meet"
          className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#0057FF] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA] group-hover:bg-[#0057FF] group-hover:text-white flex items-center justify-center transition-colors">
              <Video className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#0057FF] dark:group-hover:text-[#60A5FA] transition-colors">
                Video Meetings (Meet Now)
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                Instant Jitsi calls &amp; screen sharing
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0057FF] group-hover:translate-x-1 transition-all" />
        </Link>

        <Link
          href="/organization/calendar"
          className="group bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] hover:border-[#0057FF] p-5 shadow-2xs hover:shadow-md transition-all flex items-center justify-between"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA] group-hover:bg-[#0057FF] group-hover:text-white flex items-center justify-center transition-colors">
              <Calendar className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)] group-hover:text-[#0057FF] dark:group-hover:text-[#60A5FA] transition-colors">
                Shared Calendar
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                Meetings, invites &amp; reminders
              </p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#0057FF] group-hover:translate-x-1 transition-all" />
        </Link>
      </div>

      {/* Live Teammates Presence Strip & Directory */}
      <section className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-2xs overflow-hidden">
        <div className="p-6 border-b border-[var(--border-subtle)] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center flex-shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Live Teammates Presence
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                Scoped to organization channel{" "}
                <code className="font-mono text-[11px]">
                  presence:org:{orgId || "pending"}
                </code>
              </p>
            </div>
          </div>

          {/* Quick Status Switcher Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_STATUSES.map((st) => {
              const isSelected = currentStatus === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => void setPresenceStatus(st)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
                    isSelected
                      ? "border-[#243354] bg-[#F5EBE0] text-[#243354] dark:border-[#D9B68F] dark:bg-[#243354] dark:text-[#D9B68F]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[#475569] hover:border-[#C59B6D] dark:text-[#CBD5E1] dark:hover:border-[#D9B68F]"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: PRESENCE_STATUS_CONFIG[st].colorHex,
                    }}
                  />
                  <span>{PRESENCE_STATUS_CONFIG[st].label}</span>
                  <span className="text-[10px] opacity-75">
                    ({statusCounts[st]})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-6">
          {members.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {members.map((member) => {
                const initial = member.name.charAt(0).toUpperCase();
                return (
                  <div
                    key={member.userId}
                    className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative flex-shrink-0">
                        <div className="w-10 h-10 rounded-xl bg-[#243354] text-[#D9B68F] font-bold text-sm flex items-center justify-center">
                          {initial}
                        </div>
                        <PresenceBadge
                          status={member.status}
                          variant="dot"
                          className="absolute -bottom-0.5 -right-0.5"
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {member.name}
                          </span>
                          {member.isCurrentUser && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]">
                              You
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#64748B] dark:text-[#CBD5E1] truncate">
                          {member.email}
                        </div>
                      </div>
                    </div>

                    <PresenceBadge
                      status={member.status}
                      variant="pill"
                      size="sm"
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="text-xs text-[#64748B] dark:text-[#CBD5E1] py-4">
              Synchronizing live presence for your organization...
            </div>
          )}
        </div>
      </section>

      {/* Active Workspace Section Preview (when switching left rail tabs) */}
      {activeView !== "activity" && (
        <section className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center flex-shrink-0">
            <SectionIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              {section.title}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] mt-1">
              {section.subtitle} Navigation shell and live presence tracking are
              active for this workspace route.
            </p>
          </div>
        </section>
      )}

      {/* Status Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-[#64748B] dark:text-[#CBD5E1] uppercase tracking-wider">
              Tenant Status
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-[var(--text-primary)]">
            Active &bull; Verified
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] mt-1">
            Provisioned by Super Admin with full tenant privileges
          </p>
        </div>

        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-[#64748B] dark:text-[#CBD5E1] uppercase tracking-wider">
              Assigned RBAC Role
            </span>
            <div className="w-8 h-8 rounded-lg bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-[var(--text-primary)] capitalize">
            {currentUser?.role?.replace("_", " ") || "Member"}
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] mt-1">
            Access restricted to organization workspace (RBAC enforced)
          </p>
        </div>

        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-[#64748B] dark:text-[#CBD5E1] uppercase tracking-wider">
              Database Isolation
            </span>
            <div className="w-8 h-8 rounded-lg bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-extrabold text-[var(--text-primary)]">
            Supabase RLS Active
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] mt-1">
            Presence &amp; tenant data isolated in PostgreSQL backend
          </p>
        </div>
      </div>

      {/* Organization Account Details Card */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-2xs overflow-hidden">
        <div className="p-6 border-b border-[var(--border-subtle)] flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Organization Account Profile
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
              Credentials and contact information provisioned in Supabase
            </p>
          </div>
        </div>

        <div className="p-6 divide-y divide-[var(--border-subtle)]">
          <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <span className="text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1]">
              Organization Name
            </span>
            <span className="text-sm font-bold text-[var(--text-primary)]">
              {currentUser?.name || "Acme Corporation"}
            </span>
          </div>

          <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <span className="text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1]">
              Primary Contact Email
            </span>
            <span className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1]" />
              {currentUser?.email || "contact@acme.com"}
            </span>
          </div>

          <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <span className="text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1]">
              Tenant Account ID
            </span>
            <span className="text-xs font-mono bg-[var(--bg-canvas)] px-2 py-1 rounded text-[#475569] dark:text-[#CBD5E1] border border-[var(--border-subtle)]">
              {currentUser?.id || "org-tenant-id"}
            </span>
          </div>

          <div className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
            <span className="text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1]">
              Security Clearance
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Authenticated Organization Member
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OrganizationDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
          Loading organization workspace...
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
