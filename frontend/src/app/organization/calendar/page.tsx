"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  CalendarViewMode,
  OrganizationEvent,
  OrganizationEventReminder,
  OrganizationMember,
} from "@/lib/supabase/types";
import {
  addDays,
  endOfLocalDay,
  eventOverlapsLocalDay,
  formatEventTimeSummary,
  formatLocalTime,
  getLocalTimezoneName,
  getMonthGridDays,
  getWeekDays,
  isMultiDayEvent,
  isSameLocalDay,
  layoutOverlappingDayEvents,
  startOfLocalDay,
} from "@/lib/calendar-utils";
import { EventModal } from "@/components/calendar/EventModal";
import { ReminderBanner } from "@/components/calendar/ReminderBanner";
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Users,
  Video,
  X,
} from "lucide-react";

const VIEW_MODES: { id: CalendarViewMode; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "week", label: "Week" },
  { id: "day", label: "Day" },
  { id: "agenda", label: "Agenda" },
];

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const HOUR_HEIGHT_PX = 56; // 7 * 8px grid

function formatHourLabel(hour: number): string {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d.toLocaleTimeString([], { hour: "numeric" });
}

function OrganizationCalendarContent() {
  const searchParams = useSearchParams();
  const requestedEventId = searchParams.get("eventId");
  const handledEventParamRef = useRef<string | null>(null);

  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [showCancelled, setShowCancelled] = useState(true);

  const [events, setEvents] = useState<OrganizationEvent[]>([]);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [dueReminders, setDueReminders] = useState<OrganizationEventReminder[]>([]);
  const [currentMemberId, setCurrentMemberId] = useState<string | null>(null);
  const [isOrgAdmin, setIsOrgAdmin] = useState(false);
  const [organizationId, setOrganizationId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "view" | "edit">("create");
  const [selectedEvent, setSelectedEvent] = useState<OrganizationEvent | null>(null);
  const [draftStart, setDraftStart] = useState<Date | undefined>(undefined);
  const [draftEnd, setDraftEnd] = useState<Date | undefined>(undefined);

  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const localTz = useMemo(() => getLocalTimezoneName(), []);
  const today = useMemo(() => new Date(), []);

  // Compute query range covering active view
  const activeRange = useMemo(() => {
    if (viewMode === "month") {
      const days = getMonthGridDays(anchorDate);
      return {
        start: startOfLocalDay(days[0]).toISOString(),
        end: endOfLocalDay(days[days.length - 1]).toISOString(),
      };
    }
    if (viewMode === "week") {
      const days = getWeekDays(anchorDate);
      return {
        start: startOfLocalDay(days[0]).toISOString(),
        end: endOfLocalDay(days[6]).toISOString(),
      };
    }
    if (viewMode === "day") {
      return {
        start: startOfLocalDay(anchorDate).toISOString(),
        end: endOfLocalDay(anchorDate).toISOString(),
      };
    }
    // Agenda: 30-day window from anchorDate's month start or today
    const start = startOfLocalDay(
      new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1)
    );
    const end = endOfLocalDay(
      new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 0)
    );
    return {
      start: start.toISOString(),
      end: end.toISOString(),
    };
  }, [viewMode, anchorDate]);

  const loadEvents = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      try {
        const params = new URLSearchParams({
          start: activeRange.start,
          end: activeRange.end,
          includeCancelled: String(showCancelled),
        });
        const res = await fetch(`/api/organization/calendar/events?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));

        if (!res.ok) {
          if (json?.tableMissing) {
            setTableMissing(true);
          }
          setErrorMsg(json?.error || `Failed to load calendar (HTTP ${res.status}).`);
          return;
        }

        setTableMissing(false);
        setErrorMsg(null);
        setEvents((json.events as OrganizationEvent[]) || []);
        setMembers((json.members as OrganizationMember[]) || []);
        setCurrentMemberId(json.currentMemberId ?? null);
        setIsOrgAdmin(Boolean(json.isOrgAdmin));
        if (json.organizationId) {
          setOrganizationId(json.organizationId);
        }
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error loading calendar."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeRange, showCancelled]
  );

  const loadDueReminders = useCallback(async () => {
    try {
      const res = await fetch("/api/organization/calendar/reminders", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => ({}));
      setDueReminders((json.dueReminders as OrganizationEventReminder[]) || []);
    } catch {
      // Non-blocking background check
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadEvents();
      }
    });
    return () => {
      active = false;
    };
  }, [loadEvents]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadDueReminders();
      }
    });
    const interval = setInterval(() => {
      void loadDueReminders();
    }, 30_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [loadDueReminders]);

  // Auto-scroll Week/Day view to 08:00 AM on switch
  useEffect(() => {
    if ((viewMode === "week" || viewMode === "day") && timelineScrollRef.current) {
      timelineScrollRef.current.scrollTop = 8 * HOUR_HEIGHT_PX;
    }
  }, [viewMode]);

  // Auto-clear toast
  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  // Escape closes EventModal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && modalOpen) {
        setModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen]);

  // Supabase Realtime subscription scoped by organization_id
  useEffect(() => {
    if (!organizationId || !isSupabaseConfigured()) return;
    const supabase = createClient();

    const channel = supabase
      .channel(`org-calendar:${organizationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_events",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadEvents(true);
          void loadDueReminders();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_event_attendees",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadEvents(true);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_event_reminders",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadDueReminders();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [organizationId, loadEvents, loadDueReminders]);

  const openCreateModal = (start?: Date, end?: Date) => {
    setSelectedEvent(null);
    setDraftStart(start);
    setDraftEnd(end);
    setModalMode("create");
    setModalOpen(true);
  };

  const openViewModal = useCallback((ev: OrganizationEvent) => {
    setSelectedEvent(ev);
    setModalMode("view");
    setModalOpen(true);
  }, []);

  // Handle ?eventId= query parameter gracefully (ignore stale/deleted event IDs)
  useEffect(() => {
    if (loading || !requestedEventId) return;
    if (handledEventParamRef.current === requestedEventId) return;
    handledEventParamRef.current = requestedEventId;
    const match = events.find((ev) => ev.id === requestedEventId);
    if (match) {
      void Promise.resolve().then(() => {
        openViewModal(match);
      });
    }
  }, [loading, requestedEventId, events, openViewModal]);

  const handleOpenEventById = (eventId: string) => {
    const match = events.find((ev) => ev.id === eventId);
    if (match) {
      openViewModal(match);
    }
  };

  const handleNavigate = (direction: -1 | 0 | 1) => {
    if (direction === 0) {
      setAnchorDate(new Date());
      return;
    }
    setAnchorDate((prev) => {
      if (viewMode === "month" || viewMode === "agenda") {
        return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
      }
      if (viewMode === "week") {
        return addDays(prev, direction * 7);
      }
      return addDays(prev, direction);
    });
  };

  const headerTitle = useMemo(() => {
    if (viewMode === "month" || viewMode === "agenda") {
      return anchorDate.toLocaleDateString([], { month: "long", year: "numeric" });
    }
    if (viewMode === "week") {
      const days = getWeekDays(anchorDate);
      const startLabel = days[0].toLocaleDateString([], {
        month: "short",
        day: "numeric",
      });
      const endLabel = days[6].toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      return `${startLabel} – ${endLabel}`;
    }
    return anchorDate.toLocaleDateString([], {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }, [viewMode, anchorDate]);

  const handleReminderSnooze = async (reminderId: string, minutes: number) => {
    const res = await fetch("/api/organization/calendar/reminders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reminder_id: reminderId,
        action: "snooze",
        snooze_minutes: minutes,
      }),
    });
    if (res.ok) {
      setDueReminders((prev) => prev.filter((r) => r.id !== reminderId));
      setToastMsg(`Reminder snoozed for ${minutes} minutes.`);
    }
  };

  const handleReminderDismiss = async (reminderId: string) => {
    const res = await fetch("/api/organization/calendar/reminders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reminder_id: reminderId,
        action: "dismiss",
      }),
    });
    if (res.ok) {
      setDueReminders((prev) => prev.filter((r) => r.id !== reminderId));
    }
  };

  const handleQuickRsvp = async (
    eventId: string,
    rsvpStatus: "accepted" | "tentative" | "declined"
  ) => {
    try {
      const res = await fetch(`/api/organization/calendar/events/${eventId}/rsvp`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rsvp_status: rsvpStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.event) {
        const updated = json.event as OrganizationEvent;
        setEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
        setToastMsg(`RSVP updated to ${rsvpStatus}.`);
        void loadDueReminders();
      }
    } catch {
      // ignore
    }
  };

  const visibleEvents = useMemo(() => {
    return showCancelled
      ? events
      : events.filter((ev) => ev.status !== "cancelled");
  }, [events, showCancelled]);

  const monthDays = useMemo(() => getMonthGridDays(anchorDate), [anchorDate]);
  const weekDays = useMemo(
    () => (viewMode === "day" ? [startOfLocalDay(anchorDate)] : getWeekDays(anchorDate)),
    [viewMode, anchorDate]
  );

  const agendaGroups = useMemo(() => {
    const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
    const lastDayNum = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth() + 1,
      0
    ).getDate();
    const groups: { day: Date; events: OrganizationEvent[] }[] = [];

    for (let d = 1; d <= lastDayNum; d++) {
      const day = new Date(first.getFullYear(), first.getMonth(), d);
      const dayEvents = visibleEvents.filter((ev) => eventOverlapsLocalDay(ev, day));
      if (dayEvents.length > 0) {
        groups.push({ day, events: dayEvents });
      }
    }
    return groups;
  }, [anchorDate, visibleEvents]);

  const nowMinutesFromMidnight =
    today.getHours() * 60 + today.getMinutes();

  return (
    <div className="space-y-4 font-sans">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-40 px-4 py-3 rounded-xl bg-[#0057FF] text-white text-xs font-bold shadow-lg">
          {toastMsg}
        </div>
      )}

      {/* Due Meeting Reminders Banner */}
      <ReminderBanner
        reminders={dueReminders}
        onSnooze={handleReminderSnooze}
        onDismiss={handleReminderDismiss}
        onOpenEvent={handleOpenEventById}
      />

      {/* Setup / Error Banner */}
      {(errorMsg || tableMissing) && (
        <div className="p-4 rounded-2xl border bg-amber-50 border-amber-200 text-amber-950 dark:bg-amber-950/40 dark:border-amber-800/70 dark:text-amber-200 flex items-start gap-3 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-bold">
              {tableMissing ? "Calendar Database Migration Required: " : "Notice: "}
            </span>
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Dismiss banner"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Calendar Toolbar (8px grid: p-4, gap-4) */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-4 shadow-2xs flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0057FF] text-white flex items-center justify-center flex-shrink-0 shadow-xs">
            <CalendarIcon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                Organization Calendar
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-canvas)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                <Globe className="w-3 h-3 text-[#0057FF] dark:text-[#60A5FA]" />
                {localTz}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Schedule team meetings, manage invitations, and track reminders
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Navigation */}
          <div className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1 gap-1">
            <button
              type="button"
              onClick={() => handleNavigate(-1)}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
              aria-label="Previous period"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleNavigate(0)}
              className="px-2.5 py-1 rounded-lg text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => handleNavigate(1)}
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
              aria-label="Next period"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="px-2 text-sm font-extrabold text-[var(--text-primary)] min-w-[150px]">
            {headerTitle}
          </div>

          {/* View Mode Switcher */}
          <div
            className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1 gap-1"
            role="tablist"
            aria-label="Calendar view mode"
          >
            {VIEW_MODES.map((m) => {
              const active = viewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewMode(m.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? "bg-[#0057FF] text-white shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* Show Cancelled Toggle */}
          <button
            type="button"
            onClick={() => setShowCancelled((prev) => !prev)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              showCancelled
                ? "bg-[var(--bg-canvas)] text-[var(--text-primary)] border-[var(--border-subtle)]"
                : "bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)] opacity-75"
            }`}
          >
            {showCancelled ? "Showing Cancelled" : "Hiding Cancelled"}
          </button>

          {/* Refresh */}
          <button
            type="button"
            onClick={() => {
              void loadEvents(true);
              void loadDueReminders();
            }}
            className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[#0057FF] hover:border-[#0057FF] transition-colors cursor-pointer"
            aria-label="Refresh calendar"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>

          {/* Primary CTA */}
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] transition-colors shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Schedule Meeting</span>
          </button>
        </div>
      </div>

      {/* Main Calendar Canvas */}
      {loading ? (
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-12 flex flex-col items-center justify-center gap-3 text-[var(--text-muted)]">
          <Loader2 className="w-6 h-6 animate-spin text-[#0057FF]" />
          <span className="text-xs font-semibold">Loading organization schedule...</span>
        </div>
      ) : viewMode === "month" ? (
        /* ================= MONTH VIEW ================= */
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] overflow-hidden shadow-2xs">
          <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {WEEKDAY_LABELS.map((dayName) => (
              <div
                key={dayName}
                className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] text-center"
              >
                {dayName}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 auto-rows-[minmax(120px,1fr)]">
            {monthDays.map((day, idx) => {
              const inCurrentMonth = day.getMonth() === anchorDate.getMonth();
              const isTodayCell = isSameLocalDay(day, today);
              const dayEvents = visibleEvents.filter((ev) =>
                eventOverlapsLocalDay(ev, day)
              );

              return (
                <div
                  key={`${day.toISOString()}-${idx}`}
                  onClick={() => {
                    const start = new Date(
                      day.getFullYear(),
                      day.getMonth(),
                      day.getDate(),
                      9,
                      0,
                      0
                    );
                    const end = new Date(
                      day.getFullYear(),
                      day.getMonth(),
                      day.getDate(),
                      10,
                      0,
                      0
                    );
                    openCreateModal(start, end);
                  }}
                  className={`p-2 border-b border-r border-[var(--border-subtle)] flex flex-col gap-1 cursor-pointer transition-colors hover:bg-[#0057FF]/[0.03] ${
                    inCurrentMonth
                      ? "bg-[var(--bg-surface)]"
                      : "bg-[var(--bg-canvas)]/60 opacity-65"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                        isTodayCell
                          ? "bg-[#0057FF] text-white"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {day.getDate()}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1 overflow-hidden">
                    {dayEvents.slice(0, 3).map((ev) => {
                      const cancelled = ev.status === "cancelled";
                      const multiOrAllDay = ev.is_all_day || isMultiDayEvent(ev);
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openViewModal(ev);
                          }}
                          className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-semibold truncate border transition-colors cursor-pointer ${
                            cancelled
                              ? "bg-rose-50 text-rose-700 border-rose-200 line-through dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60"
                              : multiOrAllDay
                              ? "bg-[#0057FF] text-white border-[#0057FF] hover:bg-[#0046CC]"
                              : "bg-[#0057FF]/10 text-[#0057FF] border-[#0057FF]/25 hover:bg-[#0057FF]/15 dark:bg-[#0057FF]/20 dark:text-[#93C5FD] dark:border-[#0057FF]/40"
                          }`}
                          title={ev.title}
                        >
                          {!ev.is_all_day && !isMultiDayEvent(ev) && (
                            <span className="mr-1 opacity-80">
                              {formatLocalTime(ev.start_at)}
                            </span>
                          )}
                          <span>{ev.title}</span>
                        </button>
                      );
                    })}
                    {dayEvents.length > 3 && (
                      <div className="px-1 text-[10px] font-bold text-[#0057FF] dark:text-[#60A5FA]">
                        +{dayEvents.length - 3} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewMode === "week" || viewMode === "day" ? (
        /* ================= WEEK & DAY VIEWS ================= */
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] overflow-hidden shadow-2xs">
          {/* Day Headers + All-Day / Multi-Day Strip */}
          <div
            className={`grid border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] ${
              viewMode === "day"
                ? "grid-cols-[64px_1fr]"
                : "grid-cols-[64px_repeat(7,minmax(0,1fr))]"
            }`}
          >
            <div className="p-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-end justify-center border-r border-[var(--border-subtle)]">
              All day
            </div>
            {weekDays.map((day) => {
              const isTodayCol = isSameLocalDay(day, today);
              const allDayEvents = visibleEvents.filter(
                (ev) =>
                  (ev.is_all_day || isMultiDayEvent(ev)) &&
                  eventOverlapsLocalDay(ev, day)
              );

              return (
                <div
                  key={day.toISOString()}
                  className="p-2 border-r border-[var(--border-subtle)] last:border-r-0 space-y-1.5 min-w-0"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
                      {day.toLocaleDateString([], { weekday: "short" })}
                    </span>
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-extrabold ${
                        isTodayCol
                          ? "bg-[#0057FF] text-white"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {day.getDate()}
                    </span>
                  </div>

                  {allDayEvents.length > 0 && (
                    <div className="space-y-1">
                      {allDayEvents.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => openViewModal(ev)}
                          className={`w-full text-left px-2 py-1 rounded-lg text-[11px] font-bold truncate cursor-pointer ${
                            ev.status === "cancelled"
                              ? "bg-rose-100 text-rose-700 line-through dark:bg-rose-950/50 dark:text-rose-300"
                              : "bg-[#0057FF] text-white hover:bg-[#0046CC]"
                          }`}
                        >
                          {ev.title}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Hourly Scrollable Grid */}
          <div
            ref={timelineScrollRef}
            className="max-h-[640px] overflow-y-auto"
          >
            <div
              className={`grid relative ${
                viewMode === "day"
                  ? "grid-cols-[64px_1fr]"
                  : "grid-cols-[64px_repeat(7,minmax(0,1fr))]"
              }`}
              style={{ height: `${24 * HOUR_HEIGHT_PX}px` }}
            >
              {/* Left Hour Axis */}
              <div className="border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50">
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    style={{ height: `${HOUR_HEIGHT_PX}px` }}
                    className="pr-2 pt-1 text-right text-[10px] font-semibold text-[var(--text-muted)] border-b border-[var(--border-subtle)]/60"
                  >
                    {hour > 0 ? formatHourLabel(hour) : ""}
                  </div>
                ))}
              </div>

              {/* Day Columns */}
              {weekDays.map((day) => {
                const positioned = layoutOverlappingDayEvents(visibleEvents, day);
                const isTodayCol = isSameLocalDay(day, today);

                return (
                  <div
                    key={day.toISOString()}
                    className="relative border-r border-[var(--border-subtle)] last:border-r-0"
                  >
                    {/* Clickable Hour Slots */}
                    {HOURS.map((hour) => (
                      <div
                        key={hour}
                        onClick={() => {
                          const start = new Date(
                            day.getFullYear(),
                            day.getMonth(),
                            day.getDate(),
                            hour,
                            0,
                            0
                          );
                          const end = new Date(start.getTime() + 60 * 60_000);
                          openCreateModal(start, end);
                        }}
                        style={{ height: `${HOUR_HEIGHT_PX}px` }}
                        className="border-b border-[var(--border-subtle)]/60 hover:bg-[#0057FF]/[0.04] transition-colors cursor-pointer"
                      />
                    ))}

                    {/* Current Time Indicator */}
                    {isTodayCol && (
                      <div
                        aria-hidden="true"
                        className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                        style={{
                          top: `${(nowMinutesFromMidnight / 60) * HOUR_HEIGHT_PX}px`,
                        }}
                      >
                        <span className="w-2 h-2 rounded-full bg-[#0057FF] -ml-1" />
                        <span className="flex-1 h-[2px] bg-[#0057FF]" />
                      </div>
                    )}

                    {/* Timed Events */}
                    {positioned.map((item) => {
                      const topPx = (item.startMinute / 60) * HOUR_HEIGHT_PX;
                      const heightPx = Math.max(
                        24,
                        ((item.endMinute - item.startMinute) / 60) * HOUR_HEIGHT_PX
                      );
                      const widthPct = 100 / item.totalColumns;
                      const leftPct = item.column * widthPct;
                      const cancelled = item.event.status === "cancelled";

                      return (
                        <button
                          key={item.event.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openViewModal(item.event);
                          }}
                          style={{
                            top: `${topPx}px`,
                            height: `${heightPx}px`,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                          }}
                          className={`absolute z-10 p-1.5 rounded-xl border text-left overflow-hidden shadow-xs transition-all cursor-pointer ${
                            cancelled
                              ? "bg-rose-50 text-rose-700 border-rose-200 line-through dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-800"
                              : "bg-[#0057FF]/12 text-[var(--text-primary)] border-[#0057FF]/35 hover:bg-[#0057FF]/20 dark:bg-[#0057FF]/25 dark:border-[#0057FF]/50"
                          }`}
                        >
                          <div className="text-[11px] font-bold truncate text-[#0057FF] dark:text-[#93C5FD]">
                            {item.event.title}
                          </div>
                          {heightPx >= 40 && (
                            <div className="text-[10px] text-[var(--text-secondary)] truncate">
                              {formatLocalTime(item.event.start_at)} –{" "}
                              {formatLocalTime(item.event.end_at)}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* ================= AGENDA VIEW ================= */
        <div className="space-y-4">
          {agendaGroups.length === 0 ? (
            <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-12 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA] flex items-center justify-center">
                <CalendarIcon className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                No meetings scheduled this month
              </h2>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                Schedule a team meeting to invite organization teammates, share a video link, and set reminders.
              </p>
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Schedule Meeting</span>
              </button>
            </div>
          ) : (
            agendaGroups.map((group) => {
              const isTodayGroup = isSameLocalDay(group.day, today);
              return (
                <div
                  key={group.day.toISOString()}
                  className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] overflow-hidden shadow-2xs"
                >
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-extrabold text-[var(--text-primary)]">
                        {group.day.toLocaleDateString([], {
                          weekday: "long",
                          month: "short",
                          day: "numeric",
                        })}
                      </span>
                      {isTodayGroup && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0057FF] text-white">
                          Today
                        </span>
                      )}
                    </div>
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      {group.events.length} event{group.events.length === 1 ? "" : "s"}
                    </span>
                  </div>

                  <div className="divide-y divide-[var(--border-subtle)]">
                    {group.events.map((ev) => {
                      const cancelled = ev.status === "cancelled";
                      const isInvited = Boolean(
                        ev.attendees?.some((a) => a.user_id === currentMemberId)
                      );

                      return (
                        <div
                          key={`${group.day.toISOString()}-${ev.id}`}
                          className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-[var(--bg-canvas)]/50 transition-colors"
                        >
                          <div
                            onClick={() => openViewModal(ev)}
                            className="space-y-1.5 min-w-0 cursor-pointer flex-1"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-sm font-bold ${
                                  cancelled
                                    ? "line-through text-rose-600 dark:text-rose-400"
                                    : "text-[var(--text-primary)] hover:text-[#0057FF]"
                                }`}
                              >
                                {ev.title}
                              </span>
                              {cancelled && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70">
                                  Cancelled
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)]">
                              <span className="inline-flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5 text-[#0057FF] dark:text-[#60A5FA]" />
                                {formatEventTimeSummary(ev)}
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                                {ev.attendees?.length || 0} attendee
                                {(ev.attendees?.length || 0) === 1 ? "" : "s"}
                              </span>
                              {ev.meeting_url && (
                                <span className="inline-flex items-center gap-1 text-[#0057FF] dark:text-[#60A5FA] font-semibold">
                                  <Video className="w-3.5 h-3.5" />
                                  Video link
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                            {isInvited && !cancelled && (
                              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                                {(["accepted", "tentative", "declined"] as const).map(
                                  (rsvp) => {
                                    const active = ev.my_rsvp_status === rsvp;
                                    const label =
                                      rsvp === "accepted"
                                        ? "Accept"
                                        : rsvp === "tentative"
                                        ? "Maybe"
                                        : "Decline";
                                    return (
                                      <button
                                        key={rsvp}
                                        type="button"
                                        onClick={() => void handleQuickRsvp(ev.id, rsvp)}
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                          active
                                            ? "bg-[#0057FF] text-white"
                                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                        }`}
                                      >
                                        {label}
                                      </button>
                                    );
                                  }
                                )}
                              </div>
                            )}

                            {ev.meeting_url && !cancelled && (
                              <a
                                href={ev.meeting_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] transition-colors"
                              >
                                <span>Join</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => openViewModal(ev)}
                              className="px-3 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[#0057FF] transition-colors cursor-pointer"
                            >
                              Details
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Create / View / Edit Meeting Modal */}
      <EventModal
        open={modalOpen}
        initialMode={modalMode}
        event={selectedEvent}
        initialStart={draftStart}
        initialEnd={draftEnd}
        members={members}
        currentMemberId={currentMemberId}
        isOrgAdmin={isOrgAdmin}
        onClose={() => setModalOpen(false)}
        onSaved={(savedEvent, action, deletedId) => {
          setModalOpen(false);
          if (action === "deleted" && deletedId) {
            setEvents((prev) => prev.filter((e) => e.id !== deletedId));
            setToastMsg("Meeting deleted.");
          } else if (savedEvent) {
            if (action === "created") {
              setEvents((prev) => [...prev, savedEvent]);
              setToastMsg("Meeting scheduled.");
            } else {
              setEvents((prev) =>
                prev.map((e) => (e.id === savedEvent.id ? savedEvent : e))
              );
              setToastMsg(
                action === "cancelled"
                  ? "Meeting cancelled."
                  : action === "restored"
                  ? "Meeting restored."
                  : "Meeting updated."
              );
            }
          }
          void loadEvents(true);
          void loadDueReminders();
        }}
        onRsvpUpdated={(updatedEvent) => {
          setSelectedEvent(updatedEvent);
          setEvents((prev) =>
            prev.map((e) => (e.id === updatedEvent.id ? updatedEvent : e))
          );
          setToastMsg("RSVP updated.");
          void loadDueReminders();
        }}
      />
    </div>
  );
}

export default function OrganizationCalendarPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
          Loading organization calendar...
        </div>
      }
    >
      <OrganizationCalendarContent />
    </Suspense>
  );
}
