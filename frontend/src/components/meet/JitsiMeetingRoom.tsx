"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useWorkspacePresence } from "@/lib/supabase/presence";
import { formatCallDuration } from "@/lib/meet-utils";
import { OrganizationMeetingParticipant } from "@/lib/supabase/types";
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Lock,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  ShieldAlert,
  Users,
  Video,
  VideoOff,
  X,
} from "lucide-react";

interface JitsiExternalApiInstance {
  executeCommand: (command: string, ...args: unknown[]) => void;
  addListener: (event: string, listener: (payload: unknown) => void) => void;
  removeListener?: (event: string, listener: (payload: unknown) => void) => void;
  dispose: () => void;
}

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (
      domain: string,
      options: Record<string, unknown>
    ) => JitsiExternalApiInstance;
  }
}

interface JitsiMeetingRoomProps {
  meetingId?: string | null;
  title: string;
  roomName: string;
  meetingUrl: string;
  startedAt?: string | null;
  displayName: string;
  email?: string;
  participants?: OrganizationMeetingParticipant[];
  canEndForAll?: boolean;
  onLeave: () => void | Promise<void>;
  onEndForAll?: () => void | Promise<void>;
  onMediaStateChange?: (state: {
    is_muted?: boolean;
    is_camera_off?: boolean;
    is_screen_sharing?: boolean;
  }) => void;
}

let jitsiScriptPromise: Promise<boolean> | null = null;

function loadJitsiExternalApiScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.JitsiMeetExternalAPI) return Promise.resolve(true);
  if (jitsiScriptPromise) return jitsiScriptPromise;

  jitsiScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://meet.jit.si/external_api.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(Boolean(window.JitsiMeetExternalAPI)));
      existing.addEventListener("error", () => resolve(false));
      setTimeout(() => resolve(Boolean(window.JitsiMeetExternalAPI)), 4000);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://meet.jit.si/external_api.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.JitsiMeetExternalAPI));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return jitsiScriptPromise;
}

export function JitsiMeetingRoom({
  meetingId,
  title,
  roomName,
  meetingUrl,
  startedAt,
  displayName,
  email,
  participants = [],
  canEndForAll = false,
  onLeave,
  onEndForAll,
  onMediaStateChange,
}: JitsiMeetingRoomProps) {
  const { setPresenceStatus } = useWorkspacePresence();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<JitsiExternalApiInstance | null>(null);
  const leftAlreadyRef = useRef(false);

  const [useIframeFallback, setUseIframeFallback] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [permissionWarning, setPermissionWarning] = useState<string | null>(null);
  const [showParticipants, setShowParticipants] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const activeParticipants = participants.filter((p) => !p.left_at);

  const handleSafeLeave = useCallback(() => {
    if (leftAlreadyRef.current) return;
    leftAlreadyRef.current = true;
    void setPresenceStatus("available");
    void onLeave();
  }, [onLeave, setPresenceStatus]);

  // Live call duration timer
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Automatically set presence to In a Meeting on enter, and reset + beacon leave on tab close / unmount
  useEffect(() => {
    leftAlreadyRef.current = false;
    void setPresenceStatus("in_meeting");

    const sendLeaveBeacon = () => {
      if (leftAlreadyRef.current) return;
      leftAlreadyRef.current = true;
      void setPresenceStatus("available");
      if (meetingId && typeof navigator !== "undefined" && navigator.sendBeacon) {
        const blob = new Blob([JSON.stringify({ action: "leave" })], {
          type: "application/json",
        });
        navigator.sendBeacon(`/api/organization/meetings/${meetingId}`, blob);
      }
    };

    window.addEventListener("pagehide", sendLeaveBeacon);
    window.addEventListener("beforeunload", sendLeaveBeacon);

    return () => {
      window.removeEventListener("pagehide", sendLeaveBeacon);
      window.removeEventListener("beforeunload", sendLeaveBeacon);
      sendLeaveBeacon();
    };
  }, [meetingId, setPresenceStatus]);

  // Detect blocked camera/microphone permissions proactively
  useEffect(() => {
    let active = true;
    async function checkPermissions() {
      if (typeof navigator === "undefined" || !navigator.permissions?.query) return;
      try {
        const [camPerm, micPerm] = await Promise.all([
          navigator.permissions
            .query({ name: "camera" as PermissionName })
            .catch(() => null),
          navigator.permissions
            .query({ name: "microphone" as PermissionName })
            .catch(() => null),
        ]);
        if (!active) return;
        const blocked: string[] = [];
        if (camPerm?.state === "denied") blocked.push("Camera");
        if (micPerm?.state === "denied") blocked.push("Microphone");
        if (blocked.length > 0) {
          setPermissionWarning(
            `${blocked.join(" and ")} permission is blocked in your browser. Click the site settings icon in your address bar to allow access, then toggle your controls again.`
          );
        }
      } catch {
        // Permissions API unsupported for camera/mic on some browsers
      }
    }
    void checkPermissions();
    return () => {
      active = false;
    };
  }, []);

  // Mount Jitsi Meet External API (with clean iframe fallback)
  useEffect(() => {
    let cancelled = false;

    async function initJitsi() {
      const loaded = await loadJitsiExternalApiScript();
      if (cancelled || !containerRef.current) return;

      if (!loaded || !window.JitsiMeetExternalAPI) {
        setUseIframeFallback(true);
        return;
      }

      try {
        const api = new window.JitsiMeetExternalAPI("meet.jit.si", {
          roomName,
          parentNode: containerRef.current,
          width: "100%",
          height: "100%",
          userInfo: {
            displayName,
            email: email || undefined,
          },
          configOverwrite: {
            prejoinPageEnabled: false,
            disableDeepLinking: true,
            startWithAudioMuted: false,
            startWithVideoMuted: false,
          },
          interfaceConfigOverwrite: {
            SHOW_JITSI_WATERMARK: false,
            SHOW_WATERMARK_FOR_GUESTS: false,
          },
        });

        apiRef.current = api;

        api.addListener("videoConferenceJoined", () => {
          void setPresenceStatus("in_meeting");
        });

        api.addListener("audioMuteStatusChanged", (payload) => {
          const muted = Boolean((payload as { muted?: boolean })?.muted);
          setIsMuted(muted);
          onMediaStateChange?.({ is_muted: muted });
        });

        api.addListener("videoMuteStatusChanged", (payload) => {
          const muted = Boolean((payload as { muted?: boolean })?.muted);
          setIsCameraOff(muted);
          onMediaStateChange?.({ is_camera_off: muted });
        });

        api.addListener("screenSharingStatusChanged", (payload) => {
          const on = Boolean((payload as { on?: boolean })?.on);
          setIsScreenSharing(on);
          onMediaStateChange?.({ is_screen_sharing: on });
        });

        api.addListener("cameraError", () => {
          setPermissionWarning(
            "Camera access was denied or no camera device was found. Allow camera permissions in your browser address bar and retry."
          );
        });

        api.addListener("micError", () => {
          setPermissionWarning(
            "Microphone access was denied or unavailable. Allow microphone permissions in your browser address bar and retry."
          );
        });

        api.addListener("screenSharingError", () => {
          setPermissionWarning(
            "Screen sharing was blocked or cancelled. Please allow screen capture permission when prompted by your browser."
          );
        });

        api.addListener("videoConferenceLeft", () => {
          handleSafeLeave();
        });

        api.addListener("readyToClose", () => {
          handleSafeLeave();
        });
      } catch {
        setUseIframeFallback(true);
      }
    }

    void initJitsi();

    return () => {
      cancelled = true;
      if (apiRef.current) {
        try {
          apiRef.current.dispose();
        } catch {
          // ignore disposal errors
        }
        apiRef.current = null;
      }
    };
  }, [roomName, displayName, email, setPresenceStatus, onMediaStateChange, handleSafeLeave]);

  const handleToggleMic = async () => {
    if (apiRef.current) {
      apiRef.current.executeCommand("toggleAudio");
      return;
    }
    try {
      if (isMuted && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      }
      const next = !isMuted;
      setIsMuted(next);
      onMediaStateChange?.({ is_muted: next });
    } catch {
      setPermissionWarning(
        "Microphone access is blocked by your browser. Allow microphone permissions in site settings and try again."
      );
    }
  };

  const handleToggleCamera = async () => {
    if (apiRef.current) {
      apiRef.current.executeCommand("toggleVideo");
      return;
    }
    try {
      if (isCameraOff && navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
      }
      const next = !isCameraOff;
      setIsCameraOff(next);
      onMediaStateChange?.({ is_camera_off: next });
    } catch {
      setPermissionWarning(
        "Camera access is blocked by your browser. Allow camera permissions in site settings and try again."
      );
    }
  };

  const handleToggleScreenShare = async () => {
    if (apiRef.current) {
      apiRef.current.executeCommand("toggleShareScreen");
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setPermissionWarning(
        "Screen sharing is not supported in this browser or context."
      );
      return;
    }
    try {
      if (!isScreenSharing) {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        stream.getTracks().forEach((t) => t.stop());
      }
      const next = !isScreenSharing;
      setIsScreenSharing(next);
      onMediaStateChange?.({ is_screen_sharing: next });
    } catch {
      setPermissionWarning(
        "Screen share permission was denied or cancelled. Allow screen capture when prompted."
      );
    }
  };

  const handleCopyInvite = async () => {
    const shareUrl =
      typeof window !== "undefined" && meetingId
        ? `${window.location.origin}/organization/meet?meetingId=${meetingId}&autoJoin=1`
        : meetingUrl;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  const iframeFallbackUrl = `https://meet.jit.si/${encodeURIComponent(
    roomName
  )}#config.prejoinPageEnabled=false&config.disableDeepLinking=true&userInfo.displayName=${encodeURIComponent(
    displayName
  )}`;

  return (
    <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-lg overflow-hidden flex flex-col">
      {/* Live Call Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-subtle)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-[#243354] text-white dark:bg-[#0F172A]">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#D9B68F]/20 text-[#D9B68F] flex items-center justify-center flex-shrink-0">
            <Video className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-extrabold truncate">{title}</h2>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-200 border border-rose-400/30">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                <span>LIVE &bull; {formatCallDuration(startedAt, nowMs)}</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/10 text-[#D9B68F] border border-white/15">
                <Lock className="w-3 h-3" />
                <span>Org-Private Room</span>
              </span>
            </div>
            <p className="text-xs text-[#CBD5E1] truncate mt-0.5 font-mono">
              {roomName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white border border-white/15 transition-colors cursor-pointer"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copied Link</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Link</span>
              </>
            )}
          </button>

          <a
            href={meetingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-white border border-white/15 transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Pop Out</span>
          </a>

          <button
            type="button"
            onClick={() => setShowParticipants((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
              showParticipants
                ? "bg-[#D9B68F] text-[#0F172A] border-[#D9B68F]"
                : "bg-white/10 hover:bg-white/15 text-white border-white/15"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{Math.max(1, activeParticipants.length)}</span>
          </button>
        </div>
      </div>

      {/* Blocked Mic / Camera / Screen Share Warning */}
      {permissionWarning && (
        <div
          role="alert"
          className="px-4 sm:px-6 py-3 bg-amber-50 border-b border-amber-200 text-amber-900 dark:bg-amber-950/50 dark:border-amber-800/70 dark:text-amber-200 flex items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start sm:items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5 sm:mt-0" />
            <span className="font-medium leading-relaxed">{permissionWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setPermissionWarning(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer flex-shrink-0"
            aria-label="Dismiss permission warning"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Stage: Embedded Jitsi Video + Optional Participants Drawer */}
      <div className="flex flex-col lg:flex-row min-h-[460px] lg:min-h-[540px] bg-slate-950">
        <div className="flex-1 relative min-h-[460px] lg:min-h-[540px]">
          {useIframeFallback ? (
            <iframe
              src={iframeFallbackUrl}
              title={title}
              allow="camera; microphone; display-capture; fullscreen; clipboard-write; autoplay"
              className="w-full h-full min-h-[460px] lg:min-h-[540px] border-0"
            />
          ) : (
            <div
              ref={containerRef}
              className="w-full h-full min-h-[460px] lg:min-h-[540px]"
            />
          )}
        </div>

        {showParticipants && (
          <aside className="w-full lg:w-72 bg-[var(--bg-surface)] border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] p-4 space-y-3 overflow-y-auto max-h-[540px]">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                In This Call ({Math.max(1, activeParticipants.length)})
              </h3>
              <button
                type="button"
                onClick={() => setShowParticipants(false)}
                className="p-1 rounded-lg text-[#64748B] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Close participants panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeParticipants.length === 0 ? (
              <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] font-semibold">
                {displayName} (You)
              </div>
            ) : (
              <div className="space-y-2">
                {activeParticipants.map((p) => {
                  const name =
                    p.member?.display_name ||
                    p.member?.email?.split("@")[0] ||
                    "Team Member";
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                          {name}
                        </p>
                        <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate">
                          {p.member?.job_title || p.member?.email || "In a Meeting"}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        {p.is_screen_sharing && (
                          <span
                            title="Sharing screen"
                            className="p-1 rounded bg-[#0057FF]/15 text-[#0057FF] dark:text-[#60A5FA]"
                          >
                            <MonitorUp className="w-3 h-3" />
                          </span>
                        )}
                        {p.is_muted ? (
                          <MicOff className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <Mic className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                        {p.is_camera_off ? (
                          <VideoOff className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <Video className="w-3.5 h-3.5 text-emerald-500" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Bottom Call Controls Bar */}
      <div className="px-4 sm:px-6 py-3.5 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
          <span className="w-2 h-2 rounded-full bg-[#A855F7]" />
          <span className="font-semibold">
            Presence auto-synced to <strong className="text-[var(--text-primary)]">In a Meeting</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleMic()}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              isMuted
                ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70"
                : "bg-[var(--bg-canvas)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-[#243354] dark:hover:border-[#D9B68F]"
            }`}
          >
            {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            <span>{isMuted ? "Unmute" : "Mute"}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleCamera()}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              isCameraOff
                ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70"
                : "bg-[var(--bg-canvas)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-[#243354] dark:hover:border-[#D9B68F]"
            }`}
          >
            {isCameraOff ? (
              <VideoOff className="w-4 h-4" />
            ) : (
              <Video className="w-4 h-4" />
            )}
            <span>{isCameraOff ? "Start Video" : "Stop Video"}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleScreenShare()}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              isScreenSharing
                ? "bg-[#0057FF] text-white border-[#0057FF]"
                : "bg-[var(--bg-canvas)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:border-[#0057FF]"
            }`}
          >
            {isScreenSharing ? (
              <MonitorOff className="w-4 h-4" />
            ) : (
              <MonitorUp className="w-4 h-4" />
            )}
            <span>{isScreenSharing ? "Stop Share" : "Share Screen"}</span>
          </button>

          <button
            type="button"
            onClick={handleSafeLeave}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors cursor-pointer"
          >
            <PhoneOff className="w-4 h-4" />
            <span>Leave Call</span>
          </button>

          {canEndForAll && onEndForAll && (
            <button
              type="button"
              onClick={() => {
                leftAlreadyRef.current = true;
                void setPresenceStatus("available");
                void onEndForAll();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
              title="End call for all participants"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>End for All</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
