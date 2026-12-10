import { OrganizationEvent } from "./supabase/types";

export function getLocalTimezoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Local";
  } catch {
    return "Local";
  }
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

export function endOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function toLocalDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function toLocalTimeInputValue(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function combineLocalDateTimeToIso(
  dateStr: string,
  timeStr: string,
  endOfDay = false
): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return new Date().toISOString();
  if (endOfDay) {
    return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
  }
  const [hh, mm] = (timeStr || "00:00").split(":").map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0).toISOString();
}

export function formatLocalTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function formatLocalDateShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatEventTimeSummary(ev: OrganizationEvent): string {
  const start = new Date(ev.start_at);
  const end = new Date(ev.end_at);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return "";

  const multiDay = !isSameLocalDay(start, end);
  if (ev.is_all_day) {
    if (multiDay) {
      return `${formatLocalDateShort(ev.start_at)} – ${formatLocalDateShort(ev.end_at)} · All day`;
    }
    return `${formatLocalDateShort(ev.start_at)} · All day`;
  }
  if (multiDay) {
    return `${formatLocalDateShort(ev.start_at)} ${formatLocalTime(ev.start_at)} – ${formatLocalDateShort(ev.end_at)} ${formatLocalTime(ev.end_at)}`;
  }
  return `${formatLocalDateShort(ev.start_at)} · ${formatLocalTime(ev.start_at)} – ${formatLocalTime(ev.end_at)}`;
}

export function isMultiDayEvent(ev: OrganizationEvent): boolean {
  const start = new Date(ev.start_at);
  const end = new Date(ev.end_at);
  return !isSameLocalDay(start, end);
}

export function eventOverlapsLocalDay(ev: OrganizationEvent, day: Date): boolean {
  const dayStart = startOfLocalDay(day).getTime();
  const dayEnd = endOfLocalDay(day).getTime();
  const evStart = new Date(ev.start_at).getTime();
  const evEnd = new Date(ev.end_at).getTime();
  return evEnd >= dayStart && evStart <= dayEnd;
}

export function getMonthGridDays(anchor: Date): Date[] {
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const startOffset = firstOfMonth.getDay(); // Sunday = 0
  const gridStart = addDays(firstOfMonth, -startOffset);
  return Array.from({ length: 42 }, (_, idx) => addDays(gridStart, idx));
}

export function getWeekDays(anchor: Date): Date[] {
  const sunday = addDays(startOfLocalDay(anchor), -anchor.getDay());
  return Array.from({ length: 7 }, (_, idx) => addDays(sunday, idx));
}

export interface PositionedDayEvent {
  event: OrganizationEvent;
  startMinute: number;
  endMinute: number;
  column: number;
  totalColumns: number;
}

/**
 * Computes non-overlapping side-by-side column coordinates for timed events on a specific local day.
 */
export function layoutOverlappingDayEvents(
  events: OrganizationEvent[],
  day: Date
): PositionedDayEvent[] {
  const dayStartMs = startOfLocalDay(day).getTime();
  const dayEndMs = endOfLocalDay(day).getTime();

  const items = events
    .filter((ev) => !ev.is_all_day && !isMultiDayEvent(ev) && eventOverlapsLocalDay(ev, day))
    .map((ev) => {
      const clampedStart = Math.max(new Date(ev.start_at).getTime(), dayStartMs);
      const clampedEnd = Math.min(new Date(ev.end_at).getTime(), dayEndMs);
      const startMinute = Math.max(0, Math.floor((clampedStart - dayStartMs) / 60_000));
      const endMinute = Math.max(
        startMinute + 30,
        Math.min(1440, Math.ceil((clampedEnd - dayStartMs) / 60_000))
      );
      return { event: ev, startMinute, endMinute };
    })
    .sort((a, b) => a.startMinute - b.startMinute || b.endMinute - a.endMinute);

  if (items.length === 0) return [];

  // Group into overlapping clusters and assign greedy columns
  const result: PositionedDayEvent[] = [];
  let cluster: typeof items = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const colEnds: number[] = [];
    const placed: { item: (typeof items)[number]; col: number }[] = [];

    for (const item of cluster) {
      let assignedCol = colEnds.findIndex((endMin) => endMin <= item.startMinute);
      if (assignedCol === -1) {
        assignedCol = colEnds.length;
        colEnds.push(item.endMinute);
      } else {
        colEnds[assignedCol] = item.endMinute;
      }
      placed.push({ item, col: assignedCol });
    }

    const totalColumns = Math.max(1, colEnds.length);
    for (const p of placed) {
      result.push({
        event: p.item.event,
        startMinute: p.item.startMinute,
        endMinute: p.item.endMinute,
        column: p.col,
        totalColumns,
      });
    }
  };

  for (const item of items) {
    if (cluster.length === 0 || item.startMinute < clusterEnd) {
      cluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMinute);
    } else {
      flushCluster();
      cluster = [item];
      clusterEnd = item.endMinute;
    }
  }
  flushCluster();

  return result;
}
