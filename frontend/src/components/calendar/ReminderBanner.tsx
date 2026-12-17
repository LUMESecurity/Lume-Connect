"use client";

import { useState } from "react";
import Link from "next/link";
import { OrganizationEventReminder } from "@/lib/supabase/types";
import { formatLocalTime } from "@/lib/calendar-utils";
import { extractJitsiRoomName } from "@/lib/meet-utils";
import { BellRing, Clock, ExternalLink, Video, X } from "lucide-react";

interface ReminderBannerProps {
  reminders: OrganizationEventReminder[];
  onSnooze: (reminderId: string, minutes: number) => Promise<void>;
  onDismiss: (reminderId: string) => Promise<void>;
  onOpenEvent?: (eventId: string) => void;
}

function getCountdownLabel(startIso: string): string {
  const diffMin = Math.round((new Date(startIso).getTime() - Date.now()) / 60_000);
  if (diffMin > 1) return `Starts in ${diffMin} min`;
  if (diffMin >= 0) return "Starting now";
  return "In progress";
}

export function ReminderBanner({
  reminders,
  onSnooze,
  onDismiss,
  onOpenEvent,
}: ReminderBannerProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  if (reminders.length === 0) return null;

  const handleAction = async (
    id: string,
    fn: () => Promise<void>
  ) => {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2" role="region" aria-label="Meeting Reminders">
      {reminders.map((rem) => {
        const ev = rem.event;
        if (!ev) return null;
        const isBusy = busyId === rem.id;

        return (
          <div
            key={rem.id}
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-4 rounded-2xl border border-[#0057FF]/30 bg-[#0057FF]/8 dark:bg-[#0057FF]/15 dark:border-[#0057FF]/40 shadow-2xs"
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#0057FF] text-white flex items-center justify-center flex-shrink-0 shadow-xs">
                <BellRing className="w-5 h-5" />
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenEvent?.(ev.id)}
                    className="text-sm font-bold text-[var(--text-primary)] hover:text-[#0057FF] dark:hover:text-[#60A5FA] truncate cursor-pointer text-left"
                  >
                    {ev.title}
                  </button>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#0057FF] text-white">
                    <Clock className="w-3 h-3" />
                    {getCountdownLabel(ev.start_at)}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {ev.is_all_day
                    ? "All-day event"
                    : `${formatLocalTime(ev.start_at)} – ${formatLocalTime(ev.end_at)}`}
                  {` · Reminder (${rem.minutes_before === 0 ? "at start" : `${rem.minutes_before}m before`})`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
              {ev.meeting_url && (
                extractJitsiRoomName(ev.meeting_url) ? (
                  <Link
                    href={`/organization/meet?url=${encodeURIComponent(
                      ev.meeting_url
                    )}&title=${encodeURIComponent(ev.title)}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] transition-colors shadow-xs"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Join in Meet</span>
                  </Link>
                ) : (
                  <a
                    href={ev.meeting_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#0057FF] text-white hover:bg-[#0046CC] transition-colors shadow-xs"
                  >
                    <span>Join</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleAction(rem.id, () => onSnooze(rem.id, 5))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[#0057FF] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5 text-[#0057FF] dark:text-[#60A5FA]" />
                <span>Snooze 5m</span>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleAction(rem.id, () => onDismiss(rem.id))}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] disabled:opacity-50 transition-colors cursor-pointer"
                aria-label={`Dismiss reminder for ${ev.title}`}
              >
                <X className="w-3.5 h-3.5" />
                <span>Dismiss</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
