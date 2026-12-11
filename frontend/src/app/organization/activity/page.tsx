"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  NotificationType,
  OrganizationNotification,
} from "@/lib/supabase/types";
import {
  AlertTriangle,
  AtSign,
  Bell,
  Calendar,
  Check,
  CheckCheck,
  CheckSquare,
  Clock,
  Loader2,
  MessageSquare,
  RefreshCw,
} from "lucide-react";

type ActivityFilterKey =
  | "all"
  | "unread"
  | "message"
  | "mention"
  | "meetings"
  | "task_assigned";

const FILTER_TABS: { key: ActivityFilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "message", label: "Messages" },
  { key: "mention", label: "Mentions" },
  { key: "meetings", label: "Meetings" },
  { key: "task_assigned", label: "Assignments" },
];

function getInitials(name?: string | null): string {
  const clean = (name || "").trim();
  if (!clean) return "LC";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "Yesterday";
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year:
      date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

function getTypeMeta(type: NotificationType): {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconBoxClass: string;
  pillClass: string;
} {
  switch (type) {
    case "mention":
      return {
        label: "Mention",
        icon: AtSign,
        iconBoxClass:
          "bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA]",
        pillClass:
          "bg-[#0057FF]/10 text-[#0057FF] border-[#0057FF]/25 dark:bg-[#0057FF]/20 dark:text-[#60A5FA] dark:border-[#0057FF]/35",
      };
    case "message":
      return {
        label: "Message",
        icon: MessageSquare,
        iconBoxClass:
          "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400",
        pillClass:
          "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60",
      };
    case "meeting_invite":
      return {
        label: "Meeting",
        icon: Calendar,
        iconBoxClass:
          "bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400",
        pillClass:
          "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/60",
      };
    case "meeting_reminder":
      return {
        label: "Reminder",
        icon: Clock,
        iconBoxClass:
          "bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400",
        pillClass:
          "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60",
      };
    case "task_assigned":
      return {
        label: "Task Assigned",
        icon: CheckSquare,
        iconBoxClass:
          "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]",
        pillClass:
          "bg-[#F5EBE0] text-[#243354] border-[#D9B68F]/50 dark:bg-[#243354] dark:text-[#D9B68F] dark:border-[#D9B68F]/40",
      };
    default:
      return {
        label: "Activity",
        icon: Bell,
        iconBoxClass:
          "bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA]",
        pillClass:
          "bg-[#0057FF]/10 text-[#0057FF] border-[#0057FF]/25 dark:bg-[#0057FF]/20 dark:text-[#60A5FA] dark:border-[#0057FF]/35",
      };
  }
}

function getFallbackDestination(type: NotificationType): string {
  switch (type) {
    case "message":
    case "mention":
      return "/organization/chat";
    case "meeting_invite":
    case "meeting_reminder":
      return "/organization/calendar";
    case "task_assigned":
      return "/organization/tasks";
    default:
      return "/organization/dashboard";
  }
}

function resolveNotificationHref(notif: OrganizationNotification): string {
  const raw = notif.link_url?.trim();
  if (raw && raw.startsWith("/organization/")) {
    return raw;
  }
  return getFallbackDestination(notif.type);
}

export default function OrganizationActivityPage() {
  const router = useRouter();
  const [notifications, setNotifications] = useState<OrganizationNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<ActivityFilterKey>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [tableMissing, setTableMissing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadNotifications = useCallback(async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    }
    try {
      const res = await fetch("/api/organization/notifications", {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (json?.tableMissing) {
          setTableMissing(true);
        }
        setErrorMsg(
          json?.error || `Failed to load notifications (HTTP ${res.status}).`
        );
        return;
      }

      setTableMissing(false);
      setErrorMsg(null);
      const list = (json.notifications as OrganizationNotification[]) || [];
      setNotifications(list);
      setUnreadCount(
        typeof json.unreadCount === "number"
          ? json.unreadCount
          : list.filter((n) => !n.read_at).length
      );
      if (json.memberId) {
        setMemberId(json.memberId);
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error loading activity."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadNotifications();
    });
    return () => {
      active = false;
    };
  }, [loadNotifications]);

  // Listen to global layout Realtime triggers
  useEffect(() => {
    const onReceived = () => {
      void loadNotifications(true);
    };
    const onUpdated = () => {
      void loadNotifications(true);
    };
    window.addEventListener("lume:notification-received", onReceived);
    window.addEventListener("lume:notifications-updated", onUpdated);
    return () => {
      window.removeEventListener("lume:notification-received", onReceived);
      window.removeEventListener("lume:notifications-updated", onUpdated);
    };
  }, [loadNotifications]);

  // Direct Realtime subscription on Activity page for resilience
  useEffect(() => {
    if (!memberId || !isSupabaseConfigured()) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`activity-feed:${memberId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_notifications",
          filter: `recipient_id=eq.${memberId}`,
        },
        () => {
          void loadNotifications(true);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [memberId, loadNotifications]);

  const filterCounts = useMemo<Record<ActivityFilterKey, number>>(() => {
    return {
      all: notifications.length,
      unread: notifications.filter((n) => !n.read_at).length,
      message: notifications.filter((n) => n.type === "message").length,
      mention: notifications.filter((n) => n.type === "mention").length,
      meetings: notifications.filter(
        (n) => n.type === "meeting_invite" || n.type === "meeting_reminder"
      ).length,
      task_assigned: notifications.filter((n) => n.type === "task_assigned")
        .length,
    };
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (activeFilter === "all") return true;
      if (activeFilter === "unread") return !n.read_at;
      if (activeFilter === "meetings") {
        return n.type === "meeting_invite" || n.type === "meeting_reminder";
      }
      return n.type === activeFilter;
    });
  }, [notifications, activeFilter]);

  const markSingleRead = async (notif: OrganizationNotification) => {
    if (notif.read_at) return;
    const nowIso = new Date().toISOString();
    setMarkingId(notif.id);
    setNotifications((prev) =>
      prev.map((item) =>
        item.id === notif.id ? { ...item, read_at: nowIso } : item
      )
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    try {
      const res = await fetch("/api/organization/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: notif.id }),
      });
      if (res.ok) {
        window.dispatchEvent(new Event("lume:notifications-updated"));
      }
    } catch {
      // Non-blocking
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) return;
    const nowIso = new Date().toISOString();
    setMarkingAll(true);
    setNotifications((prev) =>
      prev.map((item) => (item.read_at ? item : { ...item, read_at: nowIso }))
    );
    setUnreadCount(0);

    try {
      const res = await fetch("/api/organization/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      if (res.ok) {
        window.dispatchEvent(new Event("lume:notifications-updated"));
      } else {
        void loadNotifications(true);
      }
    } catch {
      void loadNotifications(true);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpenNotification = async (notif: OrganizationNotification) => {
    const href = resolveNotificationHref(notif);
    if (!notif.read_at) {
      await markSingleRead(notif);
    }
    router.push(href);
  };

  return (
    <div className="space-y-6 font-sans">
      {/* Header */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA] flex items-center justify-center flex-shrink-0">
            <Bell className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">
                Workspace Activity &amp; Notifications
              </h1>
              {unreadCount > 0 && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#0057FF] text-white">
                  {unreadCount} unread
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#CBD5E1] mt-1">
              Real-time updates for mentions, team messages, meeting invites, and
              task assignments across your organization.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadNotifications(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[#0057FF] transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            disabled={markingAll || unreadCount === 0 || tableMissing}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-[#0057FF] hover:bg-[#0046CC] text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {markingAll ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCheck className="w-3.5 h-3.5" />
            )}
            <span>Mark all as read</span>
          </button>
        </div>
      </div>

      {/* Missing Table Setup Banner */}
      {tableMissing && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700/60 p-6 space-y-2"
        >
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>Notifications Table Not Initialized</span>
          </div>
          <p className="text-xs text-amber-800/90 dark:text-amber-200/90 leading-relaxed">
            The <code className="font-mono font-semibold">public.organization_notifications</code>{" "}
            table is not present in Supabase yet. Run the Ticket 1.11 SQL block
            from <code className="font-mono font-semibold">supabase/schema.sql</code>{" "}
            in your Supabase SQL Editor, then click <strong>Refresh</strong>.
          </p>
        </div>
      )}

      {/* Non-table Error Banner */}
      {errorMsg && !tableMissing && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900/60 p-4 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-300">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadNotifications(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Filter Tabs + Feed Card */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-2xs overflow-hidden">
        {/* Filter Bar (8px grid) */}
        <div className="p-4 border-b border-[var(--border-subtle)] flex items-center gap-2 overflow-x-auto">
          {FILTER_TABS.map((tab) => {
            const isActive = activeFilter === tab.key;
            const count = filterCounts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveFilter(tab.key)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-all cursor-pointer ${
                  isActive
                    ? "bg-[#0057FF] text-white border-[#0057FF] shadow-xs"
                    : "bg-[var(--bg-canvas)] text-[#475569] border-[var(--border-subtle)] hover:border-[#0057FF]/50 hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:text-[#F8FAFC]"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-[var(--bg-surface)] text-[#64748B] dark:text-[#CBD5E1] border border-[var(--border-subtle)]"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Feed Body */}
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-xs text-[#64748B] dark:text-[#CBD5E1]">
            <Loader2 className="w-6 h-6 animate-spin text-[#0057FF]" />
            <span>Loading workspace activity...</span>
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-center text-[#64748B] dark:text-[#94A3B8]">
              <Bell className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-sm">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                {activeFilter === "all"
                  ? "You're all caught up"
                  : `No ${FILTER_TABS.find((t) => t.key === activeFilter)?.label.toLowerCase()} notifications`}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                {activeFilter === "all"
                  ? "New task assignments, @mentions, chat messages, and calendar invites will appear here in real time."
                  : "Switch filters or check back later when new team activity arrives."}
              </p>
            </div>
            {activeFilter !== "all" && (
              <button
                type="button"
                onClick={() => setActiveFilter("all")}
                className="mt-1 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#0057FF]/10 text-[#0057FF] hover:bg-[#0057FF]/20 dark:bg-[#0057FF]/20 dark:text-[#60A5FA] cursor-pointer"
              >
                Show all notifications
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {filteredNotifications.map((notif) => {
              const isUnread = !notif.read_at;
              const meta = getTypeMeta(notif.type);
              const TypeIcon = meta.icon;
              const actorLabel = notif.actor_name?.trim() || "Workspace System";
              const isImageAvatar =
                Boolean(notif.actor_avatar) &&
                (notif.actor_avatar!.startsWith("http") ||
                  notif.actor_avatar!.startsWith("data:") ||
                  notif.actor_avatar!.startsWith("/"));

              return (
                <div
                  key={notif.id}
                  onClick={() => void handleOpenNotification(notif)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      void handleOpenNotification(notif);
                    }
                  }}
                  className={`group p-4 sm:px-6 flex items-start justify-between gap-4 transition-colors cursor-pointer ${
                    isUnread
                      ? "bg-[#0057FF]/[0.04] hover:bg-[#0057FF]/[0.08] dark:bg-[#0057FF]/[0.08] dark:hover:bg-[#0057FF]/[0.14]"
                      : "hover:bg-[var(--bg-canvas)]"
                  }`}
                >
                  <div className="flex items-start gap-4 min-w-0 flex-1">
                    {/* Type Icon + Unread Dot */}
                    <div className="relative flex-shrink-0 mt-0.5">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center ${meta.iconBoxClass}`}
                      >
                        <TypeIcon className="w-5 h-5" />
                      </div>
                      {isUnread && (
                        <span
                          aria-label="Unread notification"
                          className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#0057FF] ring-2 ring-[var(--bg-surface)]"
                        />
                      )}
                    </div>

                    {/* Content */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${meta.pillClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {formatRelativeTime(notif.created_at)}
                        </span>
                      </div>

                      <h3
                        className={`text-sm leading-snug ${
                          isUnread
                            ? "font-bold text-[var(--text-primary)]"
                            : "font-semibold text-[#475569] dark:text-[#CBD5E1]"
                        }`}
                      >
                        {notif.title}
                      </h3>

                      {notif.body && (
                        <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] line-clamp-2 leading-relaxed">
                          {notif.body}
                        </p>
                      )}

                      {/* Actor Attribution */}
                      <div className="flex items-center gap-2 pt-0.5">
                        {isImageAvatar ? (
                          <img
                            src={notif.actor_avatar!}
                            alt={actorLabel}
                            className="w-5 h-5 rounded-full object-cover border border-[var(--border-subtle)]"
                          />
                        ) : (
                          <span className="w-5 h-5 rounded-full bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] text-[9px] font-bold flex items-center justify-center">
                            {getInitials(actorLabel)}
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                          {actorLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {isUnread && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void markSingleRead(notif);
                        }}
                        disabled={markingId === notif.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[#0057FF] hover:border-[#0057FF] hover:bg-[#0057FF]/5 dark:text-[#60A5FA] dark:hover:bg-[#0057FF]/15 transition-colors cursor-pointer"
                      >
                        {markingId === notif.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">Mark as read</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
