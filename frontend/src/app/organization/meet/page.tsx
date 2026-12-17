"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { useWorkspacePresence } from "@/lib/supabase/presence";
import { PresenceBadge } from "@/components/PresenceBadge";
import { JitsiMeetingRoom } from "@/components/meet/JitsiMeetingRoom";
import {
  buildJitsiMeetingUrl,
  extractJitsiRoomName,
  formatCallDuration,
} from "@/lib/meet-utils";
import {
  OrganizationEvent,
  OrganizationMeeting,
  OrganizationMember,
} from "@/lib/supabase/types";
import {
  AlertTriangle,
  Calendar,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  PhoneCall,
  Plus,
  Radio,
  RefreshCw,
  Users,
  Video,
  X,
} from "lucide-react";

interface ActiveCallState {
  meetingId?: string | null;
  title: string;
  roomName: string;
  meetingUrl: string;
  startedAt: string;
  createdBy?: string | null;
}

function formatScheduledTime(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime())) return "";
  const datePart = s.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const startTime = s.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const endTime = Number.isNaN(e.getTime())
    ? ""
    : e.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return endTime ? `${datePart} · ${startTime} – ${endTime}` : `${datePart} · ${startTime}`;
}

function OrganizationMeetContent() {
  const searchParams = useSearchParams();
  const requestedMeetingId = searchParams.get("meetingId");
  const requestedUrl = searchParams.get("url");
  const requestedTitle = searchParams.get("title");
  const autoJoinParam = searchParams.get("autoJoin");
  const handledUrlJoinRef = useRef<string | null>(null);

  const { currentStatus, setPresenceStatus } = useWorkspacePresence();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [meetings, setMeetings] = useState<OrganizationMeeting[]>([]);
  const [scheduledEvents, setScheduledEvents] = useState<OrganizationEvent[]>([]);
  const [currentMember, setCurrentMember] = useState<OrganizationMember | null>(null);
  const [organizationId, setOrganizationId] = useState<string | null>(null);

  const [instantTitle, setInstantTitle] = useState("");
  const [startingCall, setStartingCall] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);

  const loadMeetings = useCallback(async (silent = false) => {
    try {
      const res = await fetch("/api/organization/meetings", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));

      if (res.status === 503 && json?.tableMissing) {
        setTableMissing(true);
        setErrorMsg(json.error || "Meetings tables not initialized.");
        return;
      }

      if (!res.ok) {
        if (!silent) {
          setErrorMsg(json?.error || `Failed to load meetings (HTTP ${res.status}).`);
        }
        return;
      }

      setTableMissing(false);
      setErrorMsg(null);
      setMeetings((json.meetings as OrganizationMeeting[]) || []);
      setScheduledEvents((json.scheduledEvents as OrganizationEvent[]) || []);
      if (json.currentMember) setCurrentMember(json.currentMember);
      if (json.organizationId) setOrganizationId(json.organizationId);
    } catch (err: unknown) {
      if (!silent) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error loading meetings."
        );
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadMeetings();
    });
    return () => {
      active = false;
    };
  }, [loadMeetings]);

  // Realtime updates for meetings & participants
  useEffect(() => {
    if (!organizationId || !isSupabaseConfigured() || tableMissing) return;
    const supabase = createClient();

    const channel = supabase
      .channel(`meet:org:${organizationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_meetings",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadMeetings(true);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_meeting_participants",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadMeetings(true);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [organizationId, tableMissing, loadMeetings]);

  const handleJoinMeeting = useCallback(
    async (meeting: OrganizationMeeting) => {
      setErrorMsg(null);
      setJoiningId(meeting.id);
      try {
        const res = await fetch(`/api/organization/meetings/${meeting.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "join" }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMsg(json?.error || "Unable to join meeting.");
          return;
        }
        const joined = (json.meeting as OrganizationMeeting) || meeting;
        setMeetings((prev) => [
          joined,
          ...prev.filter((m) => m.id !== joined.id),
        ]);
        setActiveCall({
          meetingId: joined.id,
          title: joined.title,
          roomName: joined.room_name,
          meetingUrl: joined.meeting_url,
          startedAt: joined.started_at || new Date().toISOString(),
          createdBy: joined.created_by,
        });
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error joining meeting."
        );
      } finally {
        setJoiningId(null);
      }
    },
    []
  );

  // Handle query params (?meetingId=..., ?url=...)
  useEffect(() => {
    if (loading) return;
    const paramSignature = `${requestedMeetingId || ""}|${requestedUrl || ""}|${autoJoinParam || ""}`;
    if (!requestedMeetingId && !requestedUrl) return;
    if (handledUrlJoinRef.current === paramSignature) return;
    handledUrlJoinRef.current = paramSignature;

    if (requestedMeetingId) {
      const found = meetings.find((m) => m.id === requestedMeetingId);
      if (found) {
        void Promise.resolve().then(() => {
          void handleJoinMeeting(found);
        });
        return;
      }
    }

    if (requestedUrl) {
      const extractedRoom = extractJitsiRoomName(requestedUrl);
      if (extractedRoom) {
        void Promise.resolve().then(() => {
          setActiveCall({
            meetingId: null,
            title: requestedTitle || "Scheduled Jitsi Meeting",
            roomName: extractedRoom,
            meetingUrl: buildJitsiMeetingUrl(extractedRoom),
            startedAt: new Date().toISOString(),
          });
        });
      }
    }
  }, [
    loading,
    requestedMeetingId,
    requestedUrl,
    requestedTitle,
    autoJoinParam,
    meetings,
    handleJoinMeeting,
  ]);

  const handleMeetNow = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (startingCall) return;

    setStartingCall(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/organization/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: instantTitle.trim() || "Instant Team Call",
          meeting_type: "instant",
          status: "live",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 503 && json?.tableMissing) {
        setTableMissing(true);
        setErrorMsg(json.error);
        return;
      }
      if (!res.ok || !json.meeting) {
        setErrorMsg(json?.error || "Failed to start video call.");
        return;
      }

      const created = json.meeting as OrganizationMeeting;
      setMeetings((prev) => [
        created,
        ...prev.filter((m) => m.id !== created.id),
      ]);
      setInstantTitle("");
      setActiveCall({
        meetingId: created.id,
        title: created.title,
        roomName: created.room_name,
        meetingUrl: created.meeting_url,
        startedAt: created.started_at || new Date().toISOString(),
        createdBy: created.created_by,
      });
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error starting video call."
      );
    } finally {
      setStartingCall(false);
    }
  };

  const handleJoinScheduledEvent = async (ev: OrganizationEvent) => {
    setErrorMsg(null);
    const existing = meetings.find(
      (m) => m.event_id === ev.id && m.status !== "ended"
    );
    if (existing) {
      await handleJoinMeeting(existing);
      return;
    }

    const extracted = extractJitsiRoomName(ev.meeting_url);
    if (extracted) {
      setActiveCall({
        meetingId: null,
        title: ev.title,
        roomName: extracted,
        meetingUrl: buildJitsiMeetingUrl(extracted),
        startedAt: new Date().toISOString(),
      });
      return;
    }

    // Create a live org-scoped Jitsi room linked to this calendar event
    setJoiningId(ev.id);
    try {
      const res = await fetch("/api/organization/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: ev.title,
          event_id: ev.id,
          meeting_type: "scheduled",
          status: "live",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.meeting) {
        setErrorMsg(json?.error || "Failed to launch meeting room.");
        return;
      }
      const created = json.meeting as OrganizationMeeting;
      setMeetings((prev) => [created, ...prev.filter((m) => m.id !== created.id)]);
      setActiveCall({
        meetingId: created.id,
        title: created.title,
        roomName: created.room_name,
        meetingUrl: created.meeting_url,
        startedAt: created.started_at || new Date().toISOString(),
        createdBy: created.created_by,
      });
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error launching call."
      );
    } finally {
      setJoiningId(null);
    }
  };

  const activeMeetingId = activeCall?.meetingId ?? null;

  const handleLeaveCall = useCallback(async () => {
    const leavingId = activeMeetingId;
    setActiveCall(null);
    void setPresenceStatus("available");

    if (leavingId) {
      try {
        await fetch(`/api/organization/meetings/${leavingId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "leave" }),
        });
        void loadMeetings(true);
      } catch {
        // non-blocking
      }
    }
  }, [activeMeetingId, loadMeetings, setPresenceStatus]);

  const handleEndCallForAll = useCallback(async () => {
    const endingId = activeMeetingId;
    setActiveCall(null);
    void setPresenceStatus("available");

    if (endingId) {
      try {
        await fetch(`/api/organization/meetings/${endingId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "end" }),
        });
        void loadMeetings(true);
      } catch {
        // non-blocking
      }
    }
  }, [activeMeetingId, loadMeetings, setPresenceStatus]);

  const handleEndMeetingFromList = async (meetingId: string) => {
    try {
      await fetch(`/api/organization/meetings/${meetingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "end" }),
      });
      if (activeCall?.meetingId === meetingId) {
        setActiveCall(null);
        void setPresenceStatus("available");
      }
      void loadMeetings(true);
    } catch {
      // ignore
    }
  };

  const handleMediaStateChange = useCallback(
    (state: {
      is_muted?: boolean;
      is_camera_off?: boolean;
      is_screen_sharing?: boolean;
    }) => {
      if (!activeMeetingId) return;
      void fetch(`/api/organization/meetings/${activeMeetingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_state", ...state }),
      }).catch(() => null);
    },
    [activeMeetingId]
  );

  const liveMeetings = useMemo(
    () => meetings.filter((m) => m.status === "live"),
    [meetings]
  );
  const scheduledRooms = useMemo(
    () => meetings.filter((m) => m.status === "scheduled"),
    [meetings]
  );
  const endedMeetings = useMemo(
    () => meetings.filter((m) => m.status === "ended").slice(0, 8),
    [meetings]
  );

  const activeMeetingDetails = useMemo(
    () =>
      activeMeetingId
        ? meetings.find((m) => m.id === activeMeetingId) || null
        : null,
    [activeMeetingId, meetings]
  );

  const displayName =
    currentMember?.display_name ||
    currentMember?.email?.split("@")[0] ||
    "Team Member";

  const canEndActiveForAll = Boolean(
    activeCall?.meetingId &&
      (currentMember?.role === "org_admin" ||
        (activeCall.createdBy && activeCall.createdBy === currentMember?.id))
  );

  return (
    <div className="space-y-6 font-sans">
      {/* Header / Meet Now Card (8px grid) */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#0057FF]/10 text-[#0057FF] dark:bg-[#0057FF]/20 dark:text-[#60A5FA] flex items-center justify-center flex-shrink-0">
              <Video className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">
                  Video Meetings &amp; Meet Now
                </h1>
                <PresenceBadge status={currentStatus} variant="pill" size="sm" />
              </div>
              <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#CBD5E1] mt-1">
                Start instant org-private Jitsi video calls with screen sharing, or join
                scheduled team meetings right inside Lume Connect.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRefreshing(true);
                void loadMeetings();
              }}
              disabled={refreshing}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[#0057FF] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>

            <Link
              href="/organization/calendar"
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[#D9B68F] transition-colors"
            >
              <Calendar className="w-3.5 h-3.5 text-[#243354] dark:text-[#D9B68F]" />
              <span>Schedule Meeting</span>
            </Link>
          </div>
        </div>

        {/* Instant Meet Now Launch Bar */}
        <form
          onSubmit={handleMeetNow}
          className="pt-4 border-t border-[var(--border-subtle)] flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        >
          <input
            type="text"
            value={instantTitle}
            onChange={(e) => setInstantTitle(e.target.value)}
            placeholder="Optional meeting title (e.g. Sprint Triage or Design Review)..."
            className="flex-1 px-4 py-2.5 rounded-xl text-xs sm:text-sm bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0057FF]"
          />
          <button
            type="submit"
            disabled={startingCall || tableMissing}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#243354] hover:bg-[#1B2742] text-[#D9B68F] dark:bg-[#D9B68F] dark:hover:bg-[#c59b6d] dark:text-[#0F172A] shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            {startingCall ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            <span>{startingCall ? "Starting Room..." : "Meet Now"}</span>
          </button>
        </form>
      </div>

      {/* Missing Tables Setup Notice */}
      {tableMissing && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700/60 p-6 space-y-2"
        >
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>Meetings Database Migration Required</span>
          </div>
          <p className="text-xs text-amber-800/90 dark:text-amber-200/90 leading-relaxed">
            The <code className="font-mono font-semibold">public.organization_meetings</code>{" "}
            and <code className="font-mono font-semibold">public.organization_meeting_participants</code>{" "}
            tables are not initialized in Supabase yet. Run the latest{" "}
            <code className="font-mono font-semibold">supabase/schema.sql</code> in your
            Supabase SQL Editor, then click <strong>Refresh</strong>.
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
            onClick={() => setErrorMsg(null)}
            className="p-1 rounded-lg text-red-600 dark:text-red-300 hover:bg-black/5 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Embedded Active Jitsi Call */}
      {activeCall && (
        <JitsiMeetingRoom
          meetingId={activeCall.meetingId}
          title={activeCall.title}
          roomName={activeCall.roomName}
          meetingUrl={activeCall.meetingUrl}
          startedAt={activeCall.startedAt}
          displayName={displayName}
          email={currentMember?.email}
          participants={activeMeetingDetails?.participants || []}
          canEndForAll={canEndActiveForAll}
          onLeave={handleLeaveCall}
          onEndForAll={handleEndCallForAll}
          onMediaStateChange={handleMediaStateChange}
        />
      )}

      {/* Active Calls & Upcoming Scheduled Meetings */}
      {!tableMissing && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Active Calls (Live Now) */}
          <section className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-2xs overflow-hidden flex flex-col">
            <div className="p-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400 flex items-center justify-center">
                  <Radio className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                    Active Calls ({liveMeetings.length})
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                    Live organization rooms you can join in one click.
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-3 flex-1">
              {loading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading live rooms...</span>
                </div>
              ) : liveMeetings.length === 0 ? (
                <div className="py-8 text-center space-y-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
                  <PhoneCall className="w-8 h-8 mx-auto opacity-30" />
                  <p className="font-semibold text-[var(--text-primary)]">
                    No active calls right now
                  </p>
                  <p>Click <strong>Meet Now</strong> above to start an instant video room.</p>
                </div>
              ) : (
                liveMeetings.map((m) => {
                  const isCurrentRoom = activeCall?.meetingId === m.id;
                  const count = m.active_participant_count ?? 0;
                  const canEnd =
                    currentMember?.role === "org_admin" ||
                    m.created_by === currentMember?.id;

                  return (
                    <div
                      key={m.id}
                      className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {m.title}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-600 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                            LIVE
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#64748B] dark:text-[#CBD5E1]">
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3 h-3" />
                            {count} {count === 1 ? "participant" : "participants"}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatCallDuration(m.started_at)}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                            <Lock className="w-3 h-3" />
                            Org-Scoped
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          type="button"
                          disabled={isCurrentRoom || joiningId === m.id}
                          onClick={() => void handleJoinMeeting(m)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                            isCurrentRoom
                              ? "bg-emerald-600 text-white"
                              : "bg-[#0057FF] hover:bg-[#0046CC] text-white"
                          }`}
                        >
                          {joiningId === m.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Video className="w-3.5 h-3.5" />
                          )}
                          <span>{isCurrentRoom ? "In Call" : "Join Call"}</span>
                        </button>

                        {canEnd && (
                          <button
                            type="button"
                            onClick={() => void handleEndMeetingFromList(m.id)}
                            className="px-2.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] text-[#64748B] hover:text-rose-600 hover:border-rose-300 dark:text-[#CBD5E1] cursor-pointer"
                          >
                            End
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Scheduled Meetings (Calendar & Rooms) */}
          <section className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-2xs overflow-hidden flex flex-col">
            <div className="p-5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                    Scheduled Meetings ({scheduledEvents.length + scheduledRooms.length})
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                    Join upcoming Calendar events or pre-created Jitsi rooms.
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-3 flex-1">
              {loading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading scheduled calls...</span>
                </div>
              ) : scheduledEvents.length === 0 && scheduledRooms.length === 0 ? (
                <div className="py-8 text-center space-y-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
                  <Calendar className="w-8 h-8 mx-auto opacity-30" />
                  <p className="font-semibold text-[var(--text-primary)]">
                    No upcoming scheduled meetings
                  </p>
                  <p>
                    Schedule one on the{" "}
                    <Link
                      href="/organization/calendar"
                      className="text-[#0057FF] dark:text-[#60A5FA] font-semibold hover:underline"
                    >
                      Calendar
                    </Link>{" "}
                    and generate a Jitsi link automatically.
                  </p>
                </div>
              ) : (
                <>
                  {scheduledEvents.map((ev) => {
                    const hasJitsiLink = Boolean(extractJitsiRoomName(ev.meeting_url));
                    const hasExternalLink = Boolean(ev.meeting_url && !hasJitsiLink);
                    return (
                      <div
                        key={`ev-${ev.id}`}
                        className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                            {ev.title}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-[#CBD5E1]">
                            {formatScheduledTime(ev.start_at, ev.end_at)}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {hasExternalLink ? (
                            <a
                              href={ev.meeting_url!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A]"
                            >
                              <span>Open Link</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled={joiningId === ev.id}
                              onClick={() => void handleJoinScheduledEvent(ev)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#243354] hover:bg-[#1B2742] text-[#D9B68F] dark:bg-[#D9B68F] dark:hover:bg-[#c59b6d] dark:text-[#0F172A] cursor-pointer disabled:opacity-60"
                            >
                              {joiningId === ev.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Video className="w-3.5 h-3.5" />
                              )}
                              <span>Join in Meet</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {scheduledRooms.map((m) => (
                    <div
                      key={m.id}
                      className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {m.title}
                        </div>
                        <div className="text-[11px] font-mono text-[#64748B] dark:text-[#CBD5E1] truncate">
                          {m.room_name}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={joiningId === m.id}
                        onClick={() => void handleJoinMeeting(m)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0057FF] hover:bg-[#0046CC] text-white cursor-pointer flex-shrink-0"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Launch Room</span>
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Recent Ended Calls */}
      {!tableMissing && endedMeetings.length > 0 && (
        <section className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-5 shadow-2xs space-y-3">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
            Recent Calls
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {endedMeetings.map((m) => (
              <div
                key={m.id}
                className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1"
              >
                <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                  {m.title}
                </div>
                <div className="text-[11px] text-[#64748B] dark:text-[#CBD5E1]">
                  {new Date(m.started_at).toLocaleDateString([], {
                    month: "short",
                    day: "numeric",
                  })}{" "}
                  &bull; {m.participants?.length || 1} participant
                  {(m.participants?.length || 1) === 1 ? "" : "s"}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default function OrganizationMeetPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
          Loading video meetings...
        </div>
      }
    >
      <OrganizationMeetContent />
    </Suspense>
  );
}
