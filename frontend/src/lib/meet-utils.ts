export function buildJitsiMeetingUrl(roomName: string): string {
  const cleanRoom = roomName.replace(/[^a-zA-Z0-9_-]/g, "");
  return `https://meet.jit.si/${cleanRoom}`;
}

export function extractJitsiRoomName(meetingUrl?: string | null): string | null {
  if (!meetingUrl) return null;
  try {
    const parsed = new URL(meetingUrl.trim());
    if (!parsed.hostname.toLowerCase().includes("jit.si")) {
      return null;
    }
    const segment = parsed.pathname.replace(/^\/+|\/+$/g, "").split("/")[0];
    return segment ? segment.replace(/[^a-zA-Z0-9_-]/g, "") : null;
  } catch {
    return null;
  }
}

export function generateFallbackOrgJitsiUrl(
  organizationId?: string | null,
  title?: string
): string {
  const orgPrefix = (organizationId || "workspace")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 8)
    .toLowerCase();
  const titleSlug = (title || "sync")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 18);
  const rand = Math.random().toString(36).slice(2, 10);
  const roomName = `lume-org-${orgPrefix || "ws"}-${titleSlug || "sync"}-${rand}`;
  return buildJitsiMeetingUrl(roomName);
}

export function formatCallDuration(startedAtIso?: string | null, nowMs = Date.now()): string {
  if (!startedAtIso) return "00:00";
  const startMs = new Date(startedAtIso).getTime();
  if (Number.isNaN(startMs)) return "00:00";
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
