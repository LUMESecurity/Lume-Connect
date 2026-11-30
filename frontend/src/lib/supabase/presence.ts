"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { RealtimeChannel } from "@supabase/supabase-js";
import { createClient, isSupabaseConfigured } from "./client";
import {
  AuthUser,
  PresenceStatus,
  UserRole,
  WorkspaceMemberPresence,
} from "./types";

interface TrackedPresencePayload {
  tab_id: string;
  user_id: string;
  org_id: string;
  name: string;
  email: string;
  role: UserRole;
  status: PresenceStatus;
  last_seen_at: string;
}

interface WorkspacePresenceContextValue {
  members: WorkspaceMemberPresence[];
  currentStatus: PresenceStatus;
  isConnected: boolean;
  isOnlineNetwork: boolean;
  activeTabCount: number;
  orgId: string | null;
  setPresenceStatus: (status: PresenceStatus) => Promise<void>;
}

const WorkspacePresenceContext =
  createContext<WorkspacePresenceContextValue | null>(null);

const MANUAL_PRESENCE_PREFIX = "lume_manual_presence_";
const LOCAL_TABS_PREFIX = "lume_presence_tabs_";
const LOCAL_DIRECTORY_PREFIX = "lume_presence_org_";
const TAB_TTL_MS = 45_000;

function readManualPresence(orgId: string, userId: string): PresenceStatus {
  if (typeof window === "undefined") return "available";
  try {
    const saved = localStorage.getItem(`${MANUAL_PRESENCE_PREFIX}${orgId}_${userId}`);
    if (
      saved === "available" ||
      saved === "busy" ||
      saved === "in_meeting" ||
      saved === "offline"
    ) {
      return saved;
    }
  } catch {
    // ignore storage access issues
  }
  return "available";
}

function writeManualPresence(
  orgId: string,
  userId: string,
  status: PresenceStatus
) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${MANUAL_PRESENCE_PREFIX}${orgId}_${userId}`, status);
  } catch {
    // ignore
  }
}

function readLocalTabs(orgId: string, userId: string): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(`${LOCAL_TABS_PREFIX}${orgId}_${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    const now = Date.now();
    const fresh: Record<string, number> = {};
    for (const [id, ts] of Object.entries(parsed)) {
      if (typeof ts === "number" && now - ts < TAB_TTL_MS) {
        fresh[id] = ts;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function writeLocalTabs(
  orgId: string,
  userId: string,
  tabs: Record<string, number>
) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      `${LOCAL_TABS_PREFIX}${orgId}_${userId}`,
      JSON.stringify(tabs)
    );
  } catch {
    // ignore
  }
}

function readLocalOrgDirectory(orgId: string): WorkspaceMemberPresence[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_DIRECTORY_PREFIX}${orgId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as WorkspaceMemberPresence[]) : [];
  } catch {
    return [];
  }
}

function writeLocalOrgDirectory(
  orgId: string,
  members: WorkspaceMemberPresence[]
) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      `${LOCAL_DIRECTORY_PREFIX}${orgId}`,
      JSON.stringify(members)
    );
  } catch {
    // ignore
  }
}

function mergePresenceState(
  channelState: Record<string, unknown[]>,
  persistedRows: WorkspaceMemberPresence[],
  currentUserId: string,
  orgId: string
): WorkspaceMemberPresence[] {
  const map = new Map<string, WorkspaceMemberPresence>();

  for (const row of persistedRows) {
    if (row.organizationId !== orgId) continue;
    map.set(row.userId, {
      ...row,
      activeTabs: 0,
      isCurrentUser: row.userId === currentUserId,
    });
  }

  for (const [presenceKey, metas] of Object.entries(channelState)) {
    const typedMetas = (metas || []) as Partial<TrackedPresencePayload>[];
    if (!typedMetas.length) continue;

    // Sort newest first so latest status update wins across multiple tabs
    const sorted = [...typedMetas].sort((a, b) =>
      (b.last_seen_at || "").localeCompare(a.last_seen_at || "")
    );
    const latest = sorted[0];
    if (latest.org_id && latest.org_id !== orgId) continue;

    const uid = latest.user_id || presenceKey;
    const prev = map.get(uid);
    map.set(uid, {
      userId: uid,
      organizationId: orgId,
      name: latest.name || prev?.name || latest.email || "Team Member",
      email: latest.email || prev?.email || "",
      role: latest.role || prev?.role || "member",
      status: latest.status || prev?.status || "available",
      lastSeenAt: latest.last_seen_at || new Date().toISOString(),
      activeTabs: typedMetas.length,
      isCurrentUser: uid === currentUserId,
    });
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.isCurrentUser && !b.isCurrentUser) return -1;
    if (!a.isCurrentUser && b.isCurrentUser) return 1;
    if (a.status !== "offline" && b.status === "offline") return -1;
    if (a.status === "offline" && b.status !== "offline") return 1;
    return a.name.localeCompare(b.name);
  });
}

export function WorkspacePresenceProvider({
  user,
  children,
}: {
  user: AuthUser | null;
  children: React.ReactNode;
}) {
  const orgId = user?.org_id || user?.id || null;
  const userId = user?.id || null;

  const tabIdRef = useRef<string>("");
  const channelRef = useRef<RealtimeChannel | null>(null);
  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const supabaseAuthUidRef = useRef<string | null>(null);

  const [currentStatus, setCurrentStatus] = useState<PresenceStatus>(() =>
    orgId && userId ? readManualPresence(orgId, userId) : "available"
  );
  const statusRef = useRef<PresenceStatus>(currentStatus);

  useEffect(() => {
    statusRef.current = currentStatus;
  }, [currentStatus]);

  const [isConnected, setIsConnected] = useState(false);
  const [isOnlineNetwork, setIsOnlineNetwork] = useState<boolean>(true);
  const [activeTabCount, setActiveTabCount] = useState(1);
  const [members, setMembers] = useState<WorkspaceMemberPresence[]>([]);
  const persistedRef = useRef<WorkspaceMemberPresence[]>([]);

  const persistStatusToSupabase = useCallback(
    async (nextStatus: PresenceStatus) => {
      if (!orgId || !user || !isSupabaseConfigured()) return;
      try {
        const supabase = createClient();
        let authUid = supabaseAuthUidRef.current;
        if (!authUid) {
          const {
            data: { user: authUser },
          } = await supabase.auth.getUser();
          authUid = authUser?.id || null;
          supabaseAuthUidRef.current = authUid;
        }
        if (!authUid) return;

        await supabase.from("user_presence").upsert(
          {
            organization_id: orgId,
            user_id: authUid,
            email: user.email,
            display_name: user.name || user.email,
            role: user.role,
            presence_status: nextStatus,
            last_seen_at: new Date().toISOString(),
          },
          { onConflict: "organization_id,user_id" }
        );
      } catch {
        // Keep mock/core workflows intact if user_presence table or auth session is unavailable
      }
    },
    [orgId, user]
  );

  const syncLocalDirectoryMember = useCallback(
    (status: PresenceStatus, tabsOpen: number) => {
      if (!orgId || !user || !userId) return;
      const now = new Date().toISOString();
      const existing = readLocalOrgDirectory(orgId).filter(
        (m) => m.organizationId === orgId
      );
      const nextMember: WorkspaceMemberPresence = {
        userId,
        organizationId: orgId,
        name: user.name || user.email,
        email: user.email,
        role: user.role,
        status,
        lastSeenAt: now,
        activeTabs: tabsOpen,
        isCurrentUser: true,
      };
      const updated = [
        nextMember,
        ...existing.filter((m) => m.userId !== userId),
      ];
      writeLocalOrgDirectory(orgId, updated);
      persistedRef.current = updated;
      return updated;
    },
    [orgId, user, userId]
  );

  const trackCurrentTab = useCallback(
    async (statusToTrack: PresenceStatus) => {
      if (!orgId || !user || !userId) return;
      const payload: TrackedPresencePayload = {
        tab_id: tabIdRef.current,
        user_id: userId,
        org_id: orgId,
        name: user.name || user.email,
        email: user.email,
        role: user.role,
        status: statusToTrack,
        last_seen_at: new Date().toISOString(),
      };

      const channel = channelRef.current;
      if (channel) {
        try {
          await channel.track(payload);
        } catch {
          // ignore if channel is closing
        }
      }

      if (broadcastRef.current) {
        try {
          broadcastRef.current.postMessage({
            type: "presence_update",
            payload,
          });
        } catch {
          // ignore
        }
      }
    },
    [orgId, user, userId]
  );

  const setPresenceStatus = useCallback(
    async (nextStatus: PresenceStatus) => {
      if (!orgId || !userId) return;
      statusRef.current = nextStatus;
      setCurrentStatus(nextStatus);
      writeManualPresence(orgId, userId, nextStatus);

      const tabs = readLocalTabs(orgId, userId);
      tabs[tabIdRef.current] = Date.now();
      writeLocalTabs(orgId, userId, tabs);
      const tabCount = Object.keys(tabs).length;
      setActiveTabCount(tabCount);

      const localMembers = syncLocalDirectoryMember(nextStatus, tabCount) || [];
      if (channelRef.current) {
        const state = channelRef.current.presenceState();
        setMembers(mergePresenceState(state, localMembers, userId, orgId));
      } else {
        setMembers(localMembers);
      }

      await Promise.all([
        trackCurrentTab(nextStatus),
        persistStatusToSupabase(nextStatus),
      ]);
    },
    [
      orgId,
      userId,
      syncLocalDirectoryMember,
      trackCurrentTab,
      persistStatusToSupabase,
    ]
  );

  useEffect(() => {
    if (!orgId || !user || !userId) return;
    let active = true;
    if (!tabIdRef.current) {
      tabIdRef.current =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    const currentTabId = tabIdRef.current;

    const initialManual = readManualPresence(orgId, userId);
    const tabs = readLocalTabs(orgId, userId);
    tabs[currentTabId] = Date.now();
    writeLocalTabs(orgId, userId, tabs);
    const initialTabCount = Object.keys(tabs).length;

    const initialLocal = syncLocalDirectoryMember(initialManual, initialTabCount) || [];

    // Schedule initial state alignment asynchronously to satisfy React 19 lint rules
    Promise.resolve().then(() => {
      if (!active) return;
      const isOffline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      const resolvedStatus: PresenceStatus = isOffline ? "offline" : initialManual;
      if (isOffline) {
        setIsOnlineNetwork(false);
      }
      statusRef.current = resolvedStatus;
      setCurrentStatus(resolvedStatus);
      setActiveTabCount(initialTabCount);
      setMembers(initialLocal);
    });

    // Multi-tab BroadcastChannel sync for instant local/Dev Mode cross-tab updates
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel(`lume_presence_org_${orgId}`);
      broadcastRef.current = bc;
      bc.onmessage = (event) => {
        if (!active || !event?.data) return;
        const { type, payload } = event.data as {
          type?: string;
          payload?: TrackedPresencePayload;
        };
        if (type === "presence_update" && payload?.org_id === orgId) {
          if (payload.user_id === userId) {
            statusRef.current = payload.status;
            setCurrentStatus(payload.status);
          }
          const latestTabs = readLocalTabs(orgId, userId);
          setActiveTabCount(Math.max(1, Object.keys(latestTabs).length));
          const refreshed = readLocalOrgDirectory(orgId);
          persistedRef.current = refreshed;
          if (channelRef.current) {
            setMembers(
              mergePresenceState(
                channelRef.current.presenceState(),
                refreshed,
                userId,
                orgId
              )
            );
          } else {
            setMembers(refreshed);
          }
        }
      };
    }

    const heartbeatTimer = window.setInterval(() => {
      const refreshedTabs = readLocalTabs(orgId, userId);
      refreshedTabs[currentTabId] = Date.now();
      writeLocalTabs(orgId, userId, refreshedTabs);
      setActiveTabCount(Object.keys(refreshedTabs).length);
    }, 15_000);

    const handleNetworkOffline = () => {
      if (!active) return;
      setIsOnlineNetwork(false);
      setIsConnected(false);
      setCurrentStatus("offline");
      const updated = syncLocalDirectoryMember("offline", 0) || [];
      setMembers(updated);
    };

    const handleNetworkOnline = () => {
      if (!active) return;
      setIsOnlineNetwork(true);
      const restored = readManualPresence(orgId, userId);
      statusRef.current = restored;
      setCurrentStatus(restored);
      void trackCurrentTab(restored);
      void persistStatusToSupabase(restored);
    };

    window.addEventListener("offline", handleNetworkOffline);
    window.addEventListener("online", handleNetworkOnline);

    // Subscribe to Supabase Realtime Presence (organization-scoped)
    let realtimeChannel: RealtimeChannel | null = null;
    if (isSupabaseConfigured()) {
      const supabase = createClient();

      // Load initial DB rows (RLS enforces same-org isolation)
      void (async () => {
        try {
          const {
            data: { user: authUser },
          } = await supabase.auth.getUser();
          if (authUser?.id) {
            supabaseAuthUidRef.current = authUser.id;
          }
          const { data } = await supabase
            .from("user_presence")
            .select(
              "user_id, organization_id, display_name, email, role, presence_status, last_seen_at"
            )
            .eq("organization_id", orgId);

          if (active && Array.isArray(data)) {
            const dbMembers: WorkspaceMemberPresence[] = data.map((r) => ({
              userId: r.user_id,
              organizationId: r.organization_id,
              name: r.display_name || r.email,
              email: r.email,
              role: (r.role as UserRole) || "member",
              status: (r.presence_status as PresenceStatus) || "offline",
              lastSeenAt: r.last_seen_at || new Date().toISOString(),
              isCurrentUser: r.user_id === userId || r.user_id === authUser?.id,
            }));
            persistedRef.current = dbMembers;
            const state = channelRef.current?.presenceState() ?? {};
            setMembers(mergePresenceState(state, dbMembers, userId, orgId));
          }
        } catch {
          // Graceful fallback if table is not created yet
        }
      })();

      const presenceKey = userId;
      realtimeChannel = supabase.channel(`presence:org:${orgId}`, {
        config: {
          presence: {
            key: presenceKey,
          },
        },
      });
      channelRef.current = realtimeChannel;

      const syncFromChannel = () => {
        if (!active || !realtimeChannel) return;
        const state = realtimeChannel.presenceState();
        const myMetas = (state[presenceKey] || []) as Partial<TrackedPresencePayload>[];
        if (myMetas.length > 0) {
          setActiveTabCount(myMetas.length);
        }
        setMembers(
          mergePresenceState(state, persistedRef.current, userId, orgId)
        );
      };

      realtimeChannel
        .on("presence", { event: "sync" }, syncFromChannel)
        .on("presence", { event: "join" }, syncFromChannel)
        .on("presence", { event: "leave" }, ({ key, leftPresences }) => {
          syncFromChannel();
          if (!active || !realtimeChannel) return;
          if (key === presenceKey) {
            const remaining = realtimeChannel.presenceState()[presenceKey] || [];
            // Only mark offline in DB if ALL tabs for this user in this org have closed
            if (remaining.length === 0 && leftPresences.length > 0) {
              void persistStatusToSupabase("offline");
            }
          }
        })
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "user_presence",
            filter: `organization_id=eq.${orgId}`,
          },
          (payload) => {
            if (!active) return;
            const row = payload.new as {
              user_id?: string;
              organization_id?: string;
              display_name?: string;
              email?: string;
              role?: UserRole;
              presence_status?: PresenceStatus;
              last_seen_at?: string;
            } | null;
            if (!row || !row.user_id || row.organization_id !== orgId) return;

            const updatedRow: WorkspaceMemberPresence = {
              userId: row.user_id,
              organizationId: row.organization_id,
              name: row.display_name || row.email || "Team Member",
              email: row.email || "",
              role: row.role || "member",
              status: row.presence_status || "available",
              lastSeenAt: row.last_seen_at || new Date().toISOString(),
            };
            const merged = [
              updatedRow,
              ...persistedRef.current.filter((m) => m.userId !== row.user_id),
            ];
            persistedRef.current = merged;
            syncFromChannel();
          }
        )
        .subscribe(async (status) => {
          if (!active) return;
          if (status === "SUBSCRIBED") {
            setIsConnected(true);
            await trackCurrentTab(statusRef.current);
            await persistStatusToSupabase(statusRef.current);
          } else if (status === "CHANNEL_ERROR" || status === "CLOSED") {
            setIsConnected(false);
          }
        });
    }

    const handleTabUnload = () => {
      const remainingTabs = readLocalTabs(orgId, userId);
      delete remainingTabs[currentTabId];
      writeLocalTabs(orgId, userId, remainingTabs);

      const channelMetas =
        (channelRef.current?.presenceState()?.[userId] as
          | Partial<TrackedPresencePayload>[]
          | undefined) || [];
      const otherChannelTabs = channelMetas.filter(
        (m) => m.tab_id && m.tab_id !== currentTabId
      );

      const hasOtherOpenTab =
        Object.keys(remainingTabs).length > 0 || otherChannelTabs.length > 0;

      if (channelRef.current) {
        void channelRef.current.untrack();
      }

      // Only flip to offline & update last_seen_at when the LAST tab closes
      if (!hasOtherOpenTab) {
        syncLocalDirectoryMember("offline", 0);
        void persistStatusToSupabase("offline");
      }
    };

    window.addEventListener("pagehide", handleTabUnload);
    window.addEventListener("beforeunload", handleTabUnload);

    return () => {
      active = false;
      window.clearInterval(heartbeatTimer);
      window.removeEventListener("offline", handleNetworkOffline);
      window.removeEventListener("online", handleNetworkOnline);
      window.removeEventListener("pagehide", handleTabUnload);
      window.removeEventListener("beforeunload", handleTabUnload);

      handleTabUnload();

      if (realtimeChannel) {
        const supabase = createClient();
        void supabase.removeChannel(realtimeChannel);
      }
      channelRef.current = null;

      if (bc) {
        bc.close();
      }
      broadcastRef.current = null;
    };
  }, [
    orgId,
    user,
    userId,
    syncLocalDirectoryMember,
    trackCurrentTab,
    persistStatusToSupabase,
  ]);

  const value = useMemo<WorkspacePresenceContextValue>(
    () => ({
      members,
      currentStatus,
      isConnected,
      isOnlineNetwork,
      activeTabCount,
      orgId,
      setPresenceStatus,
    }),
    [
      members,
      currentStatus,
      isConnected,
      isOnlineNetwork,
      activeTabCount,
      orgId,
      setPresenceStatus,
    ]
  );

  return React.createElement(
    WorkspacePresenceContext.Provider,
    { value },
    children
  );
}

export function useWorkspacePresence(): WorkspacePresenceContextValue {
  const ctx = useContext(WorkspacePresenceContext);
  if (!ctx) {
    return {
      members: [],
      currentStatus: "available",
      isConnected: false,
      isOnlineNetwork: true,
      activeTabCount: 1,
      orgId: null,
      setPresenceStatus: async () => { },
    };
  }
  return ctx;
}
