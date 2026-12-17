"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarAttendeeRsvpStatus,
  OrganizationEvent,
  OrganizationMember,
} from "@/lib/supabase/types";
import {
  extractJitsiRoomName,
  generateFallbackOrgJitsiUrl,
} from "@/lib/meet-utils";
import {
  combineLocalDateTimeToIso,
  formatEventTimeSummary,
  getLocalTimezoneName,
  toLocalDateInputValue,
  toLocalTimeInputValue,
} from "@/lib/calendar-utils";
import { PresenceBadge } from "@/components/PresenceBadge";
import {
  Ban,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  Loader2,
  Pencil,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Users,
  Video,
  X,
  XCircle,
} from "lucide-react";

const REMINDER_PRESETS = [
  { label: "5m", minutes: 5 },
  { label: "15m", minutes: 15 },
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
];

const RSVP_BADGES: Record<
  CalendarAttendeeRsvpStatus,
  { label: string; className: string }
> = {
  accepted: {
    label: "Accepted",
    className:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70",
  },
  tentative: {
    label: "Maybe",
    className:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70",
  },
  declined: {
    label: "Declined",
    className:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70",
  },
  pending: {
    label: "Pending",
    className:
      "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
};

interface EventModalProps {
  open: boolean;
  initialMode: "create" | "view" | "edit";
  event: OrganizationEvent | null;
  initialStart?: Date;
  initialEnd?: Date;
  members: OrganizationMember[];
  currentMemberId: string | null;
  isOrgAdmin: boolean;
  onClose: () => void;
  onSaved: (
    event: OrganizationEvent | null,
    action: "created" | "updated" | "cancelled" | "restored" | "deleted",
    deletedId?: string
  ) => void;
  onRsvpUpdated: (event: OrganizationEvent) => void;
}

function getInitialFormValues(
  initialMode: "create" | "view" | "edit",
  event: OrganizationEvent | null,
  initialStart: Date | undefined,
  initialEnd: Date | undefined,
  currentMemberId: string | null
) {
  if (event && (initialMode === "view" || initialMode === "edit")) {
    const s = new Date(event.start_at);
    const e = new Date(event.end_at);
    const rems = (event.my_reminders || []).map((r) => r.minutes_before);
    return {
      title: event.title,
      description: event.description || "",
      startDate: toLocalDateInputValue(s),
      startTime: toLocalTimeInputValue(s),
      endDate: toLocalDateInputValue(e),
      endTime: toLocalTimeInputValue(e),
      isAllDay: Boolean(event.is_all_day),
      meetingUrl: event.meeting_url || "",
      selectedMemberIds: (event.attendees || []).map((a) => a.user_id),
      reminderMinutes: rems.length > 0 ? rems : [],
    };
  }

  const baseStart = initialStart ? new Date(initialStart) : new Date();
  if (!initialStart) {
    baseStart.setMinutes(0, 0, 0);
    baseStart.setHours(baseStart.getHours() + 1);
  }
  const baseEnd = initialEnd
    ? new Date(initialEnd)
    : new Date(baseStart.getTime() + 60 * 60_000);

  return {
    title: "",
    description: "",
    startDate: toLocalDateInputValue(baseStart),
    startTime: toLocalTimeInputValue(baseStart),
    endDate: toLocalDateInputValue(baseEnd),
    endTime: toLocalTimeInputValue(baseEnd),
    isAllDay: false,
    meetingUrl: "",
    selectedMemberIds: currentMemberId ? [currentMemberId] : [],
    reminderMinutes: [15],
  };
}

export function EventModal(props: EventModalProps) {
  if (!props.open) return null;
  const modalKey = `${props.initialMode}-${props.event?.id ?? "new"}-${
    props.initialStart?.toISOString() ?? ""
  }-${props.initialEnd?.toISOString() ?? ""}`;

  return <EventModalContent key={modalKey} {...props} />;
}

function EventModalContent({
  initialMode,
  event,
  initialStart,
  initialEnd,
  members,
  currentMemberId,
  isOrgAdmin,
  onClose,
  onSaved,
  onRsvpUpdated,
}: EventModalProps) {
  const defaults = useMemo(
    () =>
      getInitialFormValues(
        initialMode,
        event,
        initialStart,
        initialEnd,
        currentMemberId
      ),
    [initialMode, event, initialStart, initialEnd, currentMemberId]
  );

  const [mode, setMode] = useState<"create" | "view" | "edit">(initialMode);
  const [title, setTitle] = useState(defaults.title);
  const [description, setDescription] = useState(defaults.description);
  const [startDate, setStartDate] = useState(defaults.startDate);
  const [startTime, setStartTime] = useState(defaults.startTime);
  const [endDate, setEndDate] = useState(defaults.endDate);
  const [endTime, setEndTime] = useState(defaults.endTime);
  const [isAllDay, setIsAllDay] = useState(defaults.isAllDay);
  const [meetingUrl, setMeetingUrl] = useState(defaults.meetingUrl);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(
    defaults.selectedMemberIds
  );
  const [memberSearch, setMemberSearch] = useState("");
  const [reminderMinutes, setReminderMinutes] = useState<number[]>(
    defaults.reminderMinutes
  );

  const [submitting, setSubmitting] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [rsvpLoading, setRsvpLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const localTz = useMemo(() => getLocalTimezoneName(), []);

  const canManageEvent = useMemo(() => {
    if (!event) return false;
    return event.created_by === currentMemberId || isOrgAdmin;
  }, [event, currentMemberId, isOrgAdmin]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (!q) return true;
      return (
        (m.display_name || "").toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
      );
    });
  }, [members, memberSearch]);

  const toggleMember = (memberId: string) => {
    if (memberId === currentMemberId || (event && memberId === event.created_by)) {
      return;
    }
    setSelectedMemberIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId]
    );
  };

  const toggleReminderPreset = (mins: number) => {
    setReminderMinutes((prev) =>
      prev.includes(mins)
        ? prev.filter((m) => m !== mins)
        : [...prev, mins].sort((a, b) => a - b)
    );
  };

  const handleGenerateJitsiLink = async () => {
    if (generatingLink) return;
    setGeneratingLink(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/organization/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || "Scheduled Team Meeting",
          meeting_type: "scheduled",
          status: "scheduled",
          event_id: event?.id || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.meeting?.meeting_url) {
        setMeetingUrl(json.meeting.meeting_url);
        return;
      }
      setMeetingUrl(generateFallbackOrgJitsiUrl(currentMemberId, title));
    } catch {
      setMeetingUrl(generateFallbackOrgJitsiUrl(currentMemberId, title));
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg("Meeting title is required.");
      return;
    }

    const startIso = combineLocalDateTimeToIso(
      startDate,
      isAllDay ? "00:00" : startTime,
      false
    );
    const endIso = combineLocalDateTimeToIso(
      endDate || startDate,
      isAllDay ? "23:59" : endTime,
      isAllDay
    );

    if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
      setErrorMsg("End date/time must be after start date/time.");
      return;
    }

    const trimmedUrl = meetingUrl.trim();
    if (trimmedUrl) {
      try {
        const parsed = new URL(trimmedUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
          setErrorMsg("Meeting link must start with http:// or https://.");
          return;
        }
      } catch {
        setErrorMsg("Please enter a valid meeting link starting with http:// or https://.");
        return;
      }
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const payload = {
        title: cleanTitle,
        description: description.trim() || null,
        start_at: startIso,
        end_at: endIso,
        is_all_day: isAllDay,
        meeting_url: trimmedUrl || null,
        attendee_ids: selectedMemberIds,
        reminder_minutes: reminderMinutes,
      };

      const isEdit = mode === "edit" && event;
      const res = await fetch(
        isEdit
          ? `/api/organization/calendar/events/${event.id}`
          : "/api/organization/calendar/events",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || `Failed to save meeting (HTTP ${res.status}).`);
        return;
      }

      onSaved(json.event as OrganizationEvent, isEdit ? "updated" : "created");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error saving meeting.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleCancel = async () => {
    if (!event || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    const nextStatus = event.status === "cancelled" ? "scheduled" : "cancelled";

    try {
      const res = await fetch(`/api/organization/calendar/events/${event.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to update meeting status.");
        return;
      }
      onSaved(
        json.event as OrganizationEvent,
        nextStatus === "cancelled" ? "cancelled" : "restored"
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!event || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/organization/calendar/events/${event.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to delete meeting.");
        return;
      }
      onSaved(null, "deleted", event.id);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRsvp = async (rsvpStatus: "accepted" | "tentative" | "declined") => {
    if (!event || rsvpLoading) return;
    setRsvpLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/organization/calendar/events/${event.id}/rsvp`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rsvp_status: rsvpStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to update RSVP.");
        return;
      }
      if (json.event) {
        onRsvpUpdated(json.event as OrganizationEvent);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error updating RSVP.");
    } finally {
      setRsvpLoading(false);
    }
  };

  const isInvited = Boolean(
    event?.attendees?.some((a) => a.user_id === currentMemberId)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={
        mode === "create"
          ? "Schedule Meeting"
          : mode === "edit"
          ? "Edit Meeting"
          : event?.title || "Meeting Details"
      }
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA] flex items-center justify-center flex-shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--text-primary)] truncate">
                {mode === "create"
                  ? "Schedule Meeting"
                  : mode === "edit"
                  ? "Edit Meeting"
                  : event?.title || "Meeting Details"}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Timezone: {localTz}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {errorMsg && (
            <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {mode === "view" && event ? (
            <>
              {/* Status + Time Summary */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${
                      event.status === "cancelled"
                        ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70"
                        : "bg-[#0057FF]/10 text-[#0057FF] border-[#0057FF]/25 dark:bg-[#0057FF]/20 dark:text-[#60A5FA] dark:border-[#0057FF]/40"
                    }`}
                  >
                    {event.status === "cancelled" ? "Cancelled" : "Scheduled"}
                  </span>
                  {event.is_all_day && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--bg-canvas)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                      All day
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <Clock className="w-4 h-4 text-[#0057FF] dark:text-[#60A5FA] flex-shrink-0" />
                  <span>{formatEventTimeSummary(event)}</span>
                </div>

                {event.creator && (
                  <p className="text-xs text-[var(--text-muted)]">
                    Organized by{" "}
                    <span className="font-semibold text-[var(--text-secondary)]">
                      {event.creator.display_name || event.creator.email}
                    </span>
                  </p>
                )}
              </div>

              {/* Meeting Join Link */}
              {event.meeting_url && (
                <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Video className="w-4 h-4 text-[#0057FF] dark:text-[#60A5FA] flex-shrink-0" />
                    <span className="text-xs font-medium text-[var(--text-secondary)] truncate">
                      {event.meeting_url}
                    </span>
                  </div>
                  {event.status === "scheduled" && (
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {extractJitsiRoomName(event.meeting_url) && (
                        <Link
                          href={`/organization/meet?url=${encodeURIComponent(
                            event.meeting_url
                          )}&title=${encodeURIComponent(event.title)}`}
                          onClick={onClose}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#243354] text-[#D9B68F] hover:bg-[#1B2742] dark:bg-[#D9B68F] dark:text-[#0F172A] transition-colors"
                        >
                          <Video className="w-3.5 h-3.5" />
                          <span>Join in Meet</span>
                        </Link>
                      )}
                      <a
                        href={event.meeting_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] transition-colors"
                      >
                        <span>Join Meeting</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* Description */}
              {event.description && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Agenda / Notes
                  </h3>
                  <p className="text-sm text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed">
                    {event.description}
                  </p>
                </div>
              )}

              {/* Current User RSVP */}
              {isInvited && event.status === "scheduled" && (
                <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Your RSVP
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={rsvpLoading}
                      onClick={() => handleRsvp("accepted")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        event.my_rsvp_status === "accepted"
                          ? "bg-emerald-600 text-white border-emerald-600"
                          : "bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-emerald-500"
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Accept</span>
                    </button>

                    <button
                      type="button"
                      disabled={rsvpLoading}
                      onClick={() => handleRsvp("tentative")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        event.my_rsvp_status === "tentative"
                          ? "bg-amber-500 text-white border-amber-500"
                          : "bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-amber-500"
                      }`}
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Maybe</span>
                    </button>

                    <button
                      type="button"
                      disabled={rsvpLoading}
                      onClick={() => handleRsvp("declined")}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        event.my_rsvp_status === "declined"
                          ? "bg-rose-600 text-white border-rose-600"
                          : "bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-rose-500"
                      }`}
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Decline</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Attendees List */}
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Users className="w-3.5 h-3.5" />
                  <span>Attendees ({event.attendees?.length || 0})</span>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {(event.attendees || []).map((att) => {
                    const badge = RSVP_BADGES[att.rsvp_status] || RSVP_BADGES.pending;
                    const label =
                      att.member?.display_name || att.member?.email || "Teammate";
                    return (
                      <div
                        key={att.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {label}
                            {att.user_id === currentMemberId ? " (You)" : ""}
                          </div>
                          {att.member?.email && (
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              {att.member.email}
                            </div>
                          )}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Reminders Info */}
              {event.my_reminders && event.my_reminders.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <Bell className="w-3.5 h-3.5 text-[#0057FF] dark:text-[#60A5FA]" />
                  <span>Reminders:</span>
                  {event.my_reminders.map((rem) => (
                    <span
                      key={rem.id}
                      className="px-2 py-0.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] font-semibold"
                    >
                      {rem.minutes_before >= 60
                        ? `${rem.minutes_before / 60}h before`
                        : `${rem.minutes_before}m before`}
                    </span>
                  ))}
                </div>
              )}
            </>
          ) : (
            <form id="calendar-event-form" onSubmit={handleSave} className="space-y-4">
              {/* Title */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[var(--text-secondary)]">
                  Meeting Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Weekly Product Sync"
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF]"
                />
              </div>

              {/* All Day Toggle */}
              <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isAllDay}
                  onChange={(e) => setIsAllDay(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0057FF] cursor-pointer"
                />
                <span>All-day event (supports multi-day range)</span>
              </label>

              {/* Date & Time Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[var(--text-secondary)]">
                    Start Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      if (!endDate || e.target.value > endDate) {
                        setEndDate(e.target.value);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF]"
                  />
                </div>

                {!isAllDay && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[var(--text-secondary)]">
                      Start Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF]"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-[var(--text-secondary)]">
                    End Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    min={startDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF]"
                  />
                </div>

                {!isAllDay && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-[var(--text-secondary)]">
                      End Time *
                    </label>
                    <input
                      type="time"
                      required
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF]"
                    />
                  </div>
                )}
              </div>

              {/* Meeting URL */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-[var(--text-secondary)]">
                    Meeting Link (optional)
                  </label>
                  <button
                    type="button"
                    disabled={generatingLink}
                    onClick={() => void handleGenerateJitsiLink()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#F5EBE0] text-[#243354] hover:bg-[#ebd9c3] dark:bg-[#243354] dark:text-[#D9B68F] dark:hover:bg-[#1B2742] border border-[#D9B68F]/50 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {generatingLink ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    <span>{generatingLink ? "Generating..." : "Generate Jitsi Link"}</span>
                  </button>
                </div>
                <div className="relative">
                  <Video className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={meetingUrl}
                    onChange={(e) => setMeetingUrl(e.target.value)}
                    placeholder="https://meet.jit.si/lume-org-..."
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF]"
                  />
                </div>
              </div>

              {/* Description */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[var(--text-secondary)]">
                  Description / Agenda
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Topics to cover, links, or preparation notes..."
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF] resize-y"
                />
              </div>

              {/* Reminder Presets */}
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-secondary)]">
                  <Bell className="w-3.5 h-3.5 text-[#0057FF] dark:text-[#60A5FA]" />
                  <span>Reminders</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  {REMINDER_PRESETS.map((preset) => {
                    const active = reminderMinutes.includes(preset.minutes);
                    return (
                      <button
                        key={preset.minutes}
                        type="button"
                        onClick={() => toggleReminderPreset(preset.minutes)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          active
                            ? "bg-[#0057FF] text-white border-[#0057FF]"
                            : "bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[#0057FF]"
                        }`}
                      >
                        {preset.label} before
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Same-Org Teammate Invite Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-secondary)]">
                    <Users className="w-3.5 h-3.5 text-[#0057FF] dark:text-[#60A5FA]" />
                    <span>Invite Teammates ({selectedMemberIds.length} selected)</span>
                  </label>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Filter active teammates..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#0057FF]"
                  />
                </div>

                <div className="max-h-40 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  {filteredMembers.length === 0 ? (
                    <div className="text-xs text-[var(--text-muted)] p-2">
                      No active teammates found.
                    </div>
                  ) : (
                    filteredMembers.map((member) => {
                      const isLocked =
                        member.id === currentMemberId ||
                        Boolean(event && member.id === event.created_by);
                      const checked = selectedMemberIds.includes(member.id);
                      const label =
                        member.display_name?.trim() || member.email.split("@")[0];

                      return (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => toggleMember(member.id)}
                          disabled={isLocked}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors ${
                            checked
                              ? "bg-[#0057FF]/10 border border-[#0057FF]/30 text-[var(--text-primary)]"
                              : "bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] text-[var(--text-secondary)]"
                          } ${isLocked ? "opacity-80 cursor-default" : "cursor-pointer"}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border flex-shrink-0 ${
                                checked
                                  ? "bg-[#0057FF] border-[#0057FF] text-white"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold truncate">
                                {label}
                                {member.id === currentMemberId ? " (You)" : ""}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {member.email}
                              </div>
                            </div>
                          </div>
                          <PresenceBadge
                            status={member.presence_status || "available"}
                            variant="dot"
                            size="sm"
                          />
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center justify-between gap-3">
          {mode === "view" && event ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {canManageEvent && (
                  <>
                    <button
                      type="button"
                      onClick={() => setMode("edit")}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleToggleCancel}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-amber-500 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {event.status === "cancelled" ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restore</span>
                        </>
                      ) : (
                        <>
                          <Ban className="w-3.5 h-3.5 text-amber-500" />
                          <span>Cancel Meeting</span>
                        </>
                      )}
                    </button>

                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={handleDelete}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="px-2 py-2 text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
                        >
                          Keep
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[#0057FF] cursor-pointer"
              >
                Close
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (mode === "edit" && event) {
                    setMode("view");
                    setErrorMsg(null);
                  } else {
                    onClose();
                  }
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[#0057FF] cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="submit"
                form="calendar-event-form"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] disabled:opacity-50 transition-colors cursor-pointer shadow-xs"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {mode === "edit" ? "Save Changes" : "Schedule Meeting"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
