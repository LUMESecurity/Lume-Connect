"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { useWorkspacePresence } from "@/lib/supabase/presence";
import {
  ChatChannel,
  ChatMessage,
  ChatReadReceipt,
  ChatTeammate,
  OrganizationMember,
  OrganizationTeam,
} from "@/lib/supabase/types";
import { TeamModal } from "@/components/chat/TeamModal";
import { ManageChannelModal } from "@/components/chat/ManageChannelModal";
import {
  AlertTriangle,
  AtSign,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  Download,
  Eye,
  File as FileIcon,
  FileText,
  ChevronRight,
  FolderKanban,
  Hash,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  Reply,
  Search,
  Send,
  Settings,
  SmilePlus,
  Trash2,
  UploadCloud,
  Users,
  Video,
  X,
} from "lucide-react";

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🎉", "🚀", "👀"] as const;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25MB

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "csv",
  "json",
  "log",
  "ts",
  "tsx",
  "js",
  "jsx",
  "py",
  "sql",
  "yml",
  "yaml",
  "xml",
  "html",
  "css",
  "env",
  "sh",
]);

function formatFileSize(bytes?: number | null): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "";
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function getAttachmentKind(
  mime?: string | null,
  filename?: string | null
): "image" | "pdf" | "text" | "other" {
  const m = (mime || "").toLowerCase();
  const ext = (filename || "").split(".").pop()?.toLowerCase() || "";

  if (
    m.startsWith("image/") ||
    ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)
  ) {
    return "image";
  }
  if (m === "application/pdf" || ext === "pdf") {
    return "pdf";
  }
  if (
    m.startsWith("text/") ||
    m === "application/json" ||
    m === "application/xml" ||
    TEXT_EXTENSIONS.has(ext)
  ) {
    return "text";
  }
  return "other";
}

function getMessageAttachmentUrl(msg: ChatMessage, download = false): string {
  const base =
    msg.attachment_url ||
    (msg.attachment_path ? `/api/organization/chat/attachments/${msg.id}` : "");
  if (!base) return "";
  if (!download) return base;
  return base.includes("?") ? `${base}&download=1` : `${base}?download=1`;
}

function getInitials(name?: string | null): string {
  const clean = (name || "").trim();
  if (!clean) return "TM";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDateDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function onlineDotClass(status: "online" | "away" | "offline"): string {
  if (status === "online") return "bg-[#22C55E]";
  if (status === "away") return "bg-amber-400";
  return "bg-slate-400";
}

function onlineLabel(status: "online" | "away" | "offline"): string {
  if (status === "online") return "Online";
  if (status === "away") return "Away";
  return "Offline";
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderMessageWithMentions(
  content: string,
  teammates: ChatTeammate[],
  currentMemberId?: string | null
): React.ReactNode {
  if (!content || teammates.length === 0) return content;

  const tokenToMember = new Map<string, ChatTeammate>();
  const tokens: string[] = [];

  for (const t of teammates) {
    const names = new Set<string>();
    if (t.display_name?.trim()) {
      names.add(t.display_name.trim());
      const first = t.display_name.trim().split(/\s+/)[0];
      if (first && first.length >= 2) names.add(first);
    }
    const emailPrefix = t.email.split("@")[0]?.trim();
    if (emailPrefix && emailPrefix.length >= 2) {
      names.add(emailPrefix);
    }
    for (const candidate of names) {
      const key = candidate.toLowerCase();
      if (!tokenToMember.has(key)) {
        tokenToMember.set(key, t);
        tokens.push(candidate);
      }
    }
  }

  if (tokens.length === 0) return content;

  tokens.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(
    `(^|[\\s(])(@(?:${tokens.map(escapeRegExp).join("|")}))(?=$|[\\s.,!?;:)'"\\]])`,
    "gi"
  );

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(content)) !== null) {
    const prefix = match[1] || "";
    const mentionText = match[2];
    const matchStart = match.index + prefix.length;

    if (matchStart > lastIndex) {
      nodes.push(content.slice(lastIndex, matchStart));
    }

    const matchedMember = tokenToMember.get(mentionText.slice(1).toLowerCase());
    const isMe = Boolean(
      currentMemberId && matchedMember && matchedMember.id === currentMemberId
    );

    nodes.push(
      <span
        key={`${matchStart}-${mentionText}`}
        className={`inline-block px-1 py-0.2 rounded-md font-semibold ${
          isMe
            ? "bg-[#D9B68F]/40 text-[#243354] dark:bg-[#D9B68F]/30 dark:text-[#D9B68F] ring-1 ring-[#D9B68F]/60"
            : "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]"
        }`}
      >
        {mentionText}
      </span>
    );

    lastIndex = matchStart + mentionText.length;
  }

  if (lastIndex < content.length) {
    nodes.push(content.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : content;
}

function OrganizationChatContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedChannelId = searchParams.get("channelId");
  const requestedMessageId = searchParams.get("messageId");
  const requestedMemberId = searchParams.get("memberId");
  const requestedTeamId = searchParams.get("teamId");
  const handledChannelParamRef = useRef<string | null>(null);
  const handledMessageParamRef = useRef<string | null>(null);
  const handledMemberParamRef = useRef<string | null>(null);
  const handledTeamParamRef = useRef<string | null>(null);
  const { members: livePresenceMembers } = useWorkspacePresence();

  // Directory & Channel state
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [teams, setTeams] = useState<OrganizationTeam[]>([]);
  const [collapsedTeamIds, setCollapsedTeamIds] = useState<Record<string, boolean>>({});
  const [teammates, setTeammates] = useState<ChatTeammate[]>([]);
  const [currentMember, setCurrentMember] = useState<OrganizationMember | null>(null);
  const [isOrgAdmin, setIsOrgAdmin] = useState(false);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);

  // Messages & Receipts state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [readReceipts, setReadReceipts] = useState<ChatReadReceipt[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tableMissing, setTableMissing] = useState(false);

  // Sidebar & mobile view
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [mobileShowThread, setMobileShowThread] = useState(false);

  // Composer / Reply / Edit / Reactions / Attachments
  // Composer / Reply / Edit / Reactions / @Mentions
  const [composerText, setComposerText] = useState("");
  const [selectedMentionIds, setSelectedMentionIds] = useState<string[]>([]);
  const [mentionMenu, setMentionMenu] = useState<{
    open: boolean;
    query: string;
    startIndex: number;
    endIndex: number;
    activeIndex: number;
  }>({ open: false, query: "", startIndex: 0, endIndex: 0, activeIndex: 0 });
  const [sending, setSending] = useState(false);
  const [startingCall, setStartingCall] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<ChatMessage | null>(null);
  const [textPreviewContent, setTextPreviewContent] = useState<string | null>(null);
  const [loadingTextPreview, setLoadingTextPreview] = useState(false);
  const [textPreviewError, setTextPreviewError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [openPickerForMsgId, setOpenPickerForMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef<number>(0);

  // Typing indicators
  const [typingUsers, setTypingUsers] = useState<
    Record<string, { memberName: string; expiresAt: number }>
  >({});
  const typingChannelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const lastTypingEmitRef = useRef<number>(0);

  // Modals: New Group Channel, Team, Manage Channel
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [newGroupTeamId, setNewGroupTeamId] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const [teamModalState, setTeamModalState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    team: OrganizationTeam | null;
  }>({ open: false, mode: "create", team: null });
  const [manageChannelOpen, setManageChannelOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messageNodeRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Merge live WorkspacePresenceProvider status with DB teammates
  const enrichedTeammates = useMemo(() => {
    const liveByEmail = new Map(
      livePresenceMembers.map((m) => [m.email.toLowerCase(), m])
    );
    return teammates.map((t) => {
      const live = liveByEmail.get(t.email.toLowerCase());
      if (!live) return t;
      const mapped: "online" | "away" | "offline" =
        live.status === "available"
          ? "online"
          : live.status === "busy" || live.status === "in_meeting"
          ? "away"
          : "offline";
      return {
        ...t,
        online_status: mapped,
        last_seen_at: live.lastSeenAt || t.last_seen_at,
      };
    });
  }, [teammates, livePresenceMembers]);

  const teammateById = useMemo(
    () => new Map(enrichedTeammates.map((t) => [t.id, t])),
    [enrichedTeammates]
  );

  const ungroupedGroupChannels = useMemo(
    () =>
      channels.filter((c) => {
        if (c.type !== "group" || c.team_id) return false;
        if (!sidebarSearch.trim()) return true;
        return (c.name || "")
          .toLowerCase()
          .includes(sidebarSearch.trim().toLowerCase());
      }),
    [channels, sidebarSearch]
  );

  const channelsByTeamId = useMemo(() => {
    const map = new Map<string, ChatChannel[]>();
    const q = sidebarSearch.trim().toLowerCase();
    for (const c of channels) {
      if (c.type !== "group" || !c.team_id) continue;
      if (q && !(c.name || "").toLowerCase().includes(q)) continue;
      if (!map.has(c.team_id)) map.set(c.team_id, []);
      map.get(c.team_id)!.push(c);
    }
    return map;
  }, [channels, sidebarSearch]);

  const filteredTeams = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (channelsByTeamId.get(t.id)?.length || 0) > 0
    );
  }, [teams, sidebarSearch, channelsByTeamId]);

  const directChannelByPeerId = useMemo(() => {
    const map = new Map<string, ChatChannel>();
    for (const ch of channels) {
      if (ch.type === "direct" && ch.peer_member?.id) {
        map.set(ch.peer_member.id, ch);
      }
    }
    return map;
  }, [channels]);

  const otherTeammates = useMemo(
    () =>
      enrichedTeammates.filter((t) => {
        if (currentMember && t.id === currentMember.id) return false;
        if (!sidebarSearch.trim()) return true;
        const q = sidebarSearch.trim().toLowerCase();
        const name = (t.display_name || t.email).toLowerCase();
        return name.includes(q) || t.email.toLowerCase().includes(q);
      }),
    [enrichedTeammates, currentMember, sidebarSearch]
  );

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || null,
    [channels, activeChannelId]
  );

  const activePeer = useMemo(() => {
    if (!activeChannel || activeChannel.type !== "direct") return null;
    const peerId = activeChannel.peer_member?.id;
    return peerId ? teammateById.get(peerId) || null : null;
  }, [activeChannel, teammateById]);

  const mentionCandidates = useMemo(() => {
    if (!mentionMenu.open || !activeChannel) return [];
    const allowedIds = activeChannel.member_ids
      ? new Set(activeChannel.member_ids)
      : null;
    const q = mentionMenu.query.trim().toLowerCase();
    return enrichedTeammates
      .filter((t) => {
        if (t.status !== "active") return false;
        if (currentMember && t.id === currentMember.id) return false;
        if (allowedIds && !allowedIds.has(t.id)) return false;
        if (!q) return true;
        const name = (t.display_name || t.email.split("@")[0]).toLowerCase();
        return name.includes(q) || t.email.toLowerCase().includes(q);
      })
      .slice(0, 8);
  }, [mentionMenu.open, mentionMenu.query, activeChannel, enrichedTeammates, currentMember]);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({
      behavior: smooth ? "smooth" : "auto",
    });
  }, []);

  // Mark channel as read
  const markChannelRead = useCallback(
    async (channelId: string, lastMessageId?: string) => {
      try {
        await fetch(`/api/organization/chat/channels/${channelId}/read`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lastReadMessageId: lastMessageId || null }),
        });
        setChannels((prev) =>
          prev.map((ch) =>
            ch.id === channelId
              ? { ...ch, unread_count: 0, unread_mention_count: 0 }
              : ch
          )
        );
        window.dispatchEvent(new Event("lume:chat-read-updated"));
      } catch {
        // non-blocking
      }
    },
    []
  );

  // Load teams
  const loadTeams = useCallback(async () => {
    try {
      const res = await fetch("/api/organization/chat/teams", {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.tableMissing) {
          setTableMissing(true);
          setErrorMsg(
            json?.error ||
              "Database tables for Teams are not initialized yet. Run supabase/schema.sql."
          );
        }
        return;
      }
      setTeams((json.teams as OrganizationTeam[]) || []);
      if (typeof json.isOrgAdmin === "boolean") {
        setIsOrgAdmin(json.isOrgAdmin);
      }
    } catch {
      // non-blocking if teams endpoint fails
    }
  }, []);

  // Load channels & teammates
  const loadChannels = useCallback(async (preserveSelection = true) => {
    try {
      const res = await fetch("/api/organization/chat/channels", {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json?.tableMissing) setTableMissing(true);
        setErrorMsg(
          json?.error || `Failed to load chat channels (HTTP ${res.status}).`
        );
        return;
      }

      setTableMissing(false);
      const fetchedChannels = (json.channels as ChatChannel[]) || [];
      setChannels(fetchedChannels);
      setTeammates((json.teammates as ChatTeammate[]) || []);
      if (json.currentMember) {
        setCurrentMember(json.currentMember);
        if (json.currentMember.role === "org_admin") {
          setIsOrgAdmin(true);
        }
      }
      if (json.organizationId) setOrganizationId(json.organizationId);

      setActiveChannelId((prev) => {
        if (preserveSelection && prev && fetchedChannels.some((c) => c.id === prev)) {
          return prev;
        }
        const general = fetchedChannels.find(
          (c) => c.type === "group" && c.name?.toLowerCase() === "general"
        );
        return general?.id || fetchedChannels[0]?.id || null;
      });
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error loading chat."
      );
    } finally {
      setLoadingChannels(false);
    }
  }, []);

  // Load messages for active channel
  const loadMessages = useCallback(
    async (channelId: string, silent = false) => {
      try {
        const res = await fetch(
          `/api/organization/chat/channels/${channelId}/messages`,
          { cache: "no-store" }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (json?.tableMissing) setTableMissing(true);
          if (!silent) {
            setErrorMsg(json?.error || "Failed to load messages.");
          }
          return;
        }

        const fetchedMsgs = (json.messages as ChatMessage[]) || [];
        setMessages(fetchedMsgs);
        setReadReceipts((json.readReceipts as ChatReadReceipt[]) || []);

        const lastMsg = fetchedMsgs[fetchedMsgs.length - 1];
        if (lastMsg) {
          void markChannelRead(channelId, lastMsg.id);
        }
        if (!silent) {
          setTimeout(() => scrollToBottom(false), 40);
        }
      } catch (err: unknown) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error ? err.message : "Network error loading messages."
          );
        }
      } finally {
        if (!silent) setLoadingMessages(false);
      }
    },
    [markChannelRead, scrollToBottom]
  );

  const selectChannel = useCallback((channelId: string) => {
    setActiveChannelId(channelId);
    setLoadingMessages(true);
    setReplyTo(null);
    setEditingMessage(null);
    setPendingFile(null);
    setIsDraggingFile(false);
    dragCounterRef.current = 0;
    if (fileInputRef.current) fileInputRef.current.value = "";
    setSelectedMentionIds([]);
    setMentionMenu({
      open: false,
      query: "",
      startIndex: 0,
      endIndex: 0,
      activeIndex: 0,
    });
    setOpenPickerForMsgId(null);
    setTypingUsers({});
    setMobileShowThread(true);
  }, []);

  // Handle ?channelId= query parameter gracefully (ignore stale/deleted channel IDs)
  useEffect(() => {
    if (loadingChannels || !requestedChannelId) return;
    if (handledChannelParamRef.current === requestedChannelId) return;
    handledChannelParamRef.current = requestedChannelId;
    const match = channels.find((ch) => ch.id === requestedChannelId);
    if (match) {
      void Promise.resolve().then(() => {
        selectChannel(match.id);
      });
    }
  }, [loadingChannels, requestedChannelId, channels, selectChannel]);

  // Handle ?teamId= query parameter (expand team & open its first channel)
  useEffect(() => {
    if (loadingChannels || requestedChannelId || !requestedTeamId) return;
    if (handledTeamParamRef.current === requestedTeamId) return;
    handledTeamParamRef.current = requestedTeamId;
    const teamChannel = channels.find(
      (ch) => ch.type === "group" && ch.team_id === requestedTeamId
    );
    void Promise.resolve().then(() => {
      setCollapsedTeamIds((prev) => ({ ...prev, [requestedTeamId]: false }));
      if (teamChannel) {
        selectChannel(teamChannel.id);
      }
    });
  }, [loadingChannels, requestedChannelId, requestedTeamId, channels, selectChannel]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadChannels(false);
        void loadTeams();
      }
    });
    return () => {
      active = false;
    };
  }, [loadChannels, loadTeams]);

  useEffect(() => {
    if (!activeChannelId) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadMessages(activeChannelId);
    });
    return () => {
      active = false;
    };
  }, [activeChannelId, loadMessages]);

  // Close preview modal on Escape
  useEffect(() => {
    if (!previewAttachment) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreviewAttachment(null);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [previewAttachment]);

  // Auto-grow textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [composerText]);

  // Expire stale typing indicators every 1s
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingUsers((prev) => {
        const entries = Object.entries(prev).filter(
          ([, info]) => info.expiresAt > now
        );
        if (entries.length === Object.keys(prev).length) return prev;
        return Object.fromEntries(entries);
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Realtime: Active channel messages, reactions, read receipts, and typing broadcast
  useEffect(() => {
    if (!activeChannelId || !isSupabaseConfigured()) return;
    const supabase = createClient();

    const channel = supabase
      .channel(`chat:channel:${activeChannelId}`, {
        config: { broadcast: { self: false } },
      })
      .on(
        "broadcast",
        { event: "typing" },
        ({ payload }) => {
          const data = payload as {
            memberId?: string;
            memberName?: string;
            isTyping?: boolean;
          };
          if (!data?.memberId || data.memberId === currentMember?.id) return;
          setTypingUsers((prev) => {
            if (!data.isTyping) {
              const next = { ...prev };
              delete next[data.memberId!];
              return next;
            }
            return {
              ...prev,
              [data.memberId!]: {
                memberName: data.memberName || "Teammate",
                expiresAt: Date.now() + 3000,
              },
            };
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
          filter: `channel_id=eq.${activeChannelId}`,
        },
        (payload) => {
          const newMsg = payload.new as ChatMessage;
          if (!newMsg?.id) return;

          setMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            const parent = newMsg.reply_to_id
              ? prev.find((m) => m.id === newMsg.reply_to_id)
              : undefined;
            const enriched: ChatMessage = {
              ...newMsg,
              attachment_url: newMsg.deleted_at
                ? null
                : newMsg.attachment_url ||
                  (newMsg.attachment_path
                    ? `/api/organization/chat/attachments/${newMsg.id}`
                    : null),
              reply_to: parent
                ? {
                    id: parent.id,
                    sender_id: parent.sender_id,
                    sender_name: parent.sender_name,
                    content: parent.deleted_at
                      ? "This message was deleted"
                      : parent.content ||
                        (parent.attachment_name ? `📎 ${parent.attachment_name}` : ""),
                    attachment_name: parent.deleted_at
                      ? null
                      : parent.attachment_name || null,
                    deleted_at: parent.deleted_at,
                  }
                : null,
              reactions: [],
            };
            return [...prev, enriched];
          });

          if (newMsg.sender_id && newMsg.sender_id !== currentMember?.id) {
            setTypingUsers((prev) => {
              const next = { ...prev };
              delete next[newMsg.sender_id!];
              return next;
            });
            void markChannelRead(activeChannelId, newMsg.id);
          }
          setTimeout(() => scrollToBottom(true), 40);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "chat_messages",
          filter: `channel_id=eq.${activeChannelId}`,
        },
        (payload) => {
          const updated = payload.new as ChatMessage;
          if (!updated?.id) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === updated.id
                ? {
                    ...m,
                    content: updated.deleted_at ? "" : updated.content,
                    attachment_url: updated.deleted_at
                      ? null
                      : updated.attachment_url ?? m.attachment_url,
                    attachment_path: updated.deleted_at
                      ? null
                      : updated.attachment_path ?? m.attachment_path,
                    attachment_name: updated.deleted_at
                      ? null
                      : updated.attachment_name ?? m.attachment_name,
                    attachment_size: updated.deleted_at
                      ? null
                      : updated.attachment_size ?? m.attachment_size,
                    attachment_type: updated.deleted_at
                      ? null
                      : updated.attachment_type ?? m.attachment_type,
                    mentions: updated.deleted_at ? [] : updated.mentions,
                    edited_at: updated.edited_at,
                    deleted_at: updated.deleted_at,
                  }
                : m
            )
          );
          if (updated.deleted_at) {
            void loadChannels(true);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_message_reactions",
        },
        () => {
          void loadMessages(activeChannelId, true);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_read_receipts",
          filter: `channel_id=eq.${activeChannelId}`,
        },
        (payload) => {
          const receipt = payload.new as ChatReadReceipt;
          if (!receipt?.member_id) return;
          setReadReceipts((prev) => [
            receipt,
            ...prev.filter((r) => r.member_id !== receipt.member_id),
          ]);
        }
      )
      .subscribe();

    typingChannelRef.current = channel;

    return () => {
      typingChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [
    activeChannelId,
    currentMember?.id,
    loadChannels,
    loadMessages,
    markChannelRead,
    scrollToBottom,
  ]);

  // Realtime: Org-wide channel & message notifications for unread counts
  useEffect(() => {
    if (!organizationId || !isSupabaseConfigured()) return;
    const supabase = createClient();

    const orgChannel = supabase
      .channel(`chat:org:${organizationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_messages",
          filter: `organization_id=eq.${organizationId}`,
        },
        (payload) => {
          const incoming = payload.new as ChatMessage;
          if (!incoming?.channel_id) return;
          setChannels((prev) =>
            prev.map((ch) => {
              if (ch.id !== incoming.channel_id) return ch;
              const isOtherSender =
                incoming.sender_id && incoming.sender_id !== currentMember?.id;
              const isInactive = incoming.channel_id !== activeChannelId;
              const isMentionedMe =
                Boolean(currentMember) &&
                Array.isArray(incoming.mentions) &&
                incoming.mentions.includes(currentMember!.id);
              return {
                ...ch,
                last_message_preview:
                  incoming.content ||
                  (incoming.attachment_name ? `📎 ${incoming.attachment_name}` : ""),
                last_message_at: incoming.created_at,
                unread_count:
                  isOtherSender && isInactive
                    ? (ch.unread_count || 0) + 1
                    : ch.unread_count || 0,
                unread_mention_count:
                  isOtherSender && isInactive && isMentionedMe
                    ? (ch.unread_mention_count || 0) + 1
                    : ch.unread_mention_count || 0,
              };
            })
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "chat_messages",
          filter: `organization_id=eq.${organizationId}`,
        },
        (payload) => {
          const updated = payload.new as ChatMessage;
          if (updated?.deleted_at) {
            void loadChannels(true);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_channels",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadChannels(true);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_channel_members",
        },
        () => {
          void loadChannels(true);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_teams",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadTeams();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_team_members",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadTeams();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(orgChannel);
    };
  }, [organizationId, activeChannelId, currentMember, loadChannels, loadTeams]);

  // Emit throttled typing broadcast
  const emitTyping = useCallback(
    (isTyping: boolean) => {
      if (!typingChannelRef.current || !currentMember) return;
      const now = Date.now();
      if (isTyping && now - lastTypingEmitRef.current < 1500) return;
      lastTypingEmitRef.current = now;

      void typingChannelRef.current.send({
        type: "broadcast",
        event: "typing",
        payload: {
          memberId: currentMember.id,
          memberName:
            currentMember.display_name ||
            currentMember.email.split("@")[0] ||
            "Teammate",
          isTyping,
        },
      });
    },
    [currentMember]
  );

  // Open or create 1-on-1 DM
  const handleSelectTeammate = useCallback(
    async (teammate: ChatTeammate) => {
      setErrorMsg(null);
      const existing = directChannelByPeerId.get(teammate.id);
      if (existing) {
        selectChannel(existing.id);
        return;
      }

      try {
        const res = await fetch("/api/organization/chat/channels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "direct",
            targetMemberId: teammate.id,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.channel) {
          setErrorMsg(json?.error || "Failed to open direct conversation.");
          return;
        }

        const created = json.channel as ChatChannel;
        setChannels((prev) => [
          created,
          ...prev.filter((c) => c.id !== created.id),
        ]);
        selectChannel(created.id);
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Network error opening direct chat."
        );
      }
    },
    [directChannelByPeerId, selectChannel]
  );

  // Handle ?memberId= deep link from Global Search
  useEffect(() => {
    if (loadingChannels || !requestedMemberId) return;
    if (handledMemberParamRef.current === requestedMemberId) return;
    const match = enrichedTeammates.find((t) => t.id === requestedMemberId);
    if (match && (!currentMember || match.id !== currentMember.id)) {
      handledMemberParamRef.current = requestedMemberId;
      void Promise.resolve().then(() => {
        void handleSelectTeammate(match);
      });
    }
  }, [
    loadingChannels,
    requestedMemberId,
    enrichedTeammates,
    currentMember,
    handleSelectTeammate,
  ]);

  // Create Group Channel
  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = groupName.trim().replace(/^#/, "");
    if (!cleanName || creatingGroup) return;

    setCreatingGroup(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/organization/chat/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "group",
          name: cleanName,
          description: groupDesc.trim(),
          teamId: newGroupTeamId || null,
          memberIds: selectedMemberIds,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.channel) {
        if (json?.tableMissing) setTableMissing(true);
        setErrorMsg(json?.error || "Failed to create group channel.");
        return;
      }

      const created = json.channel as ChatChannel;
      setChannels((prev) => [created, ...prev]);
      if (created.team_id) {
        setCollapsedTeamIds((prev) => ({ ...prev, [created.team_id!]: false }));
      }
      selectChannel(created.id);
      setNewGroupOpen(false);
      setGroupName("");
      setGroupDesc("");
      setNewGroupTeamId("");
      setSelectedMemberIds([]);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error creating group."
      );
    } finally {
      setCreatingGroup(false);
    }
  };

  // Start a Jitsi video call directly from the active Group Channel or 1-on-1 DM
  const handleStartVideoCall = async () => {
    if (!activeChannel || !activeChannelId || startingCall) return;
    setStartingCall(true);
    setErrorMsg(null);

    const callTitle =
      activeChannel.type === "group"
        ? `#${activeChannel.name || "channel"} Video Call`
        : `Call with ${activePeer?.display_name || activePeer?.email?.split("@")[0] || "Teammate"}`;

    try {
      const res = await fetch("/api/organization/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: callTitle,
          channel_id: activeChannelId,
          meeting_type: "instant",
          status: "live",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 503 && json?.tableMissing) {
        setErrorMsg(
          json.error ||
            "Meetings table not initialized yet. Run the latest supabase/schema.sql first."
        );
        return;
      }
      if (!res.ok || !json.meeting) {
        setErrorMsg(json?.error || "Failed to start video call.");
        return;
      }

      const meetingId = json.meeting.id as string;
      const joinPath = `/organization/meet?meetingId=${meetingId}&autoJoin=1`;

      // Post a quick invite message into the chat channel so teammates can join
      await fetch(`/api/organization/chat/channels/${activeChannelId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: `Started a video call: ${callTitle}\nJoin call: ${joinPath}`,
        }),
      }).catch(() => null);

      router.push(joinPath);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error starting video call."
      );
    } finally {
      setStartingCall(false);
    }
  };

  // File attachment selection & validation
  const handleSelectAttachmentFile = useCallback((file: File | null | undefined) => {
    if (!file) return;
    if (file.size <= 0) {
      setErrorMsg("Cannot attach an empty file.");
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setErrorMsg("File exceeds the 25MB attachment limit.");
      return;
    }
    setErrorMsg(null);
    setEditingMessage(null);
    setPendingFile(file);
  }, []);

  const handleOpenPreview = useCallback(async (msg: ChatMessage) => {
    setPreviewAttachment(msg);
    setTextPreviewContent(null);
    setTextPreviewError(null);

    const kind = getAttachmentKind(msg.attachment_type, msg.attachment_name);
    if (kind === "text") {
      const url = getMessageAttachmentUrl(msg, false);
      if (!url) return;
      setLoadingTextPreview(true);
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) {
          throw new Error(`Failed to load file preview (HTTP ${res.status}).`);
        }
        const rawText = await res.text();
        setTextPreviewContent(
          rawText.length > 200000
            ? `${rawText.slice(0, 200000)}\n\n... (preview truncated, click Download for full file)`
            : rawText
        );
      } catch (err: unknown) {
        setTextPreviewError(
          err instanceof Error ? err.message : "Unable to preview text file."
        );
      } finally {
        setLoadingTextPreview(false);
      }
    } else {
      setLoadingTextPreview(false);
    }
  }, []);
  // Update composer text & detect @mention trigger (skipping emails like name@company.com)
  const handleComposerChange = (value: string, cursorPos: number | null) => {
    setComposerText(value);
    emitTyping(value.trim().length > 0);

    const pos = cursorPos ?? value.length;
    const textBeforeCursor = value.slice(0, pos);
    const mentionMatch = /(?:^|[\s(])@([^\s@]{0,40})$/.exec(textBeforeCursor);

    if (mentionMatch) {
      const query = mentionMatch[1] || "";
      const atIndex = pos - query.length - 1;
      setMentionMenu({
        open: true,
        query,
        startIndex: atIndex,
        endIndex: pos,
        activeIndex: 0,
      });
    } else if (mentionMenu.open) {
      setMentionMenu((prev) => ({ ...prev, open: false }));
    }
  };

  const insertMention = (teammate: ChatTeammate) => {
    const label =
      teammate.display_name?.trim() || teammate.email.split("@")[0] || "Member";
    const before = composerText.slice(0, mentionMenu.startIndex);
    const after = composerText.slice(mentionMenu.endIndex);
    const inserted = `@${label} `;
    const nextText = `${before}${inserted}${after}`;

    setComposerText(nextText);
    setSelectedMentionIds((prev) =>
      prev.includes(teammate.id) ? prev : [...prev, teammate.id]
    );
    setMentionMenu({
      open: false,
      query: "",
      startIndex: 0,
      endIndex: 0,
      activeIndex: 0,
    });

    const nextCaret = before.length + inserted.length;
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  // Send or Edit Message
  const handleSendOrEdit = async () => {
    const content = composerText.trim();
    if (!activeChannelId || sending || uploadingFile) return;
    if (editingMessage && !content) return;
    if (!editingMessage && !content && !pendingFile) return;

    setSending(true);
    setErrorMsg(null);
    emitTyping(false);

    try {
      if (editingMessage) {
        const res = await fetch(
          `/api/organization/chat/messages/${editingMessage.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              content,
              mentions: selectedMentionIds,
            }),
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.message) {
          if (json?.tableMissing) setTableMissing(true);
          setErrorMsg(json?.error || "Failed to edit message.");
          return;
        }
        const updated = json.message as ChatMessage;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === updated.id
              ? {
                  ...m,
                  content: updated.content,
                  mentions: updated.mentions,
                  edited_at: updated.edited_at,
                }
              : m
          )
        );
        setEditingMessage(null);
        setComposerText("");
        setSelectedMentionIds([]);
        return;
      }

      let uploadedAttachment: {
        attachment_path: string;
        attachment_name: string;
        attachment_size: number;
        attachment_type: string;
      } | null = null;

      if (pendingFile) {
        setUploadingFile(true);
        const formData = new FormData();
        formData.append("file", pendingFile);
        formData.append("channelId", activeChannelId);

        const uploadRes = await fetch("/api/organization/chat/attachments", {
          method: "POST",
          body: formData,
        });
        const uploadJson = await uploadRes.json().catch(() => ({}));
        setUploadingFile(false);

        if (!uploadRes.ok || !uploadJson.attachment) {
          setErrorMsg(uploadJson?.error || "Failed to upload file attachment.");
          return;
        }
        uploadedAttachment = uploadJson.attachment;
      }

      const res = await fetch(
        `/api/organization/chat/channels/${activeChannelId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content,
            replyToId: replyTo?.id || null,
            attachment: uploadedAttachment,
            mentions: selectedMentionIds,
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.message) {
        if (json?.tableMissing) setTableMissing(true);
        setErrorMsg(json?.error || "Failed to send message.");
        return;
      }

      const sent = json.message as ChatMessage;
      setMessages((prev) =>
        prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]
      );
      setChannels((prev) =>
        prev.map((ch) =>
          ch.id === activeChannelId
            ? {
                ...ch,
                last_message_preview:
                  sent.content ||
                  (sent.attachment_name ? `📎 ${sent.attachment_name}` : ""),
                last_message_at: sent.created_at,
                unread_count: 0,
                unread_mention_count: 0,
              }
            : ch
        )
      );
      setComposerText("");
      setPendingFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setSelectedMentionIds([]);
      setReplyTo(null);
      setTimeout(() => scrollToBottom(true), 30);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error sending message."
      );
    } finally {
      setUploadingFile(false);
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      const res = await fetch(`/api/organization/chat/messages/${msgId}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to delete message.");
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                content: "",
                attachment_url: null,
                attachment_path: null,
                attachment_name: null,
                attachment_size: null,
                attachment_type: null,
                mentions: [],
                deleted_at: json.message?.deleted_at || new Date().toISOString(),
              }
            : m
        )
      );
      void loadChannels(true);
      if (editingMessage?.id === msgId) {
        setEditingMessage(null);
        setComposerText("");
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error deleting message."
      );
    }
  };

  const handleToggleReaction = async (msgId: string, emoji: string) => {
    setOpenPickerForMsgId(null);
    try {
      const res = await fetch(
        `/api/organization/chat/messages/${msgId}/reactions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ emoji }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to update reaction.");
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, reactions: json.reactions || [] } : m
        )
      );
    } catch {
      // non-blocking
    }
  };

  const jumpToMessage = useCallback((messageId: string) => {
    const node = messageNodeRefs.current[messageId];
    if (!node) return;
    node.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMsgId(messageId);
    setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1800);
  }, []);

  // Handle ?messageId= deep link once messages are loaded
  useEffect(() => {
    if (loadingMessages || !requestedMessageId) return;
    if (handledMessageParamRef.current === requestedMessageId) return;
    if (messages.some((m) => m.id === requestedMessageId)) {
      handledMessageParamRef.current = requestedMessageId;
      setTimeout(() => jumpToMessage(requestedMessageId), 60);
    }
  }, [loadingMessages, requestedMessageId, messages, jumpToMessage]);

  // Compute read receipts mapped to the latest message read by other members
  const seenByMessageId = useMemo(() => {
    const map = new Map<string, ChatTeammate[]>();
    if (!messages.length) return map;

    const latestMsgId = messages[messages.length - 1]?.id;
    for (const receipt of readReceipts) {
      if (currentMember && receipt.member_id === currentMember.id) continue;
      const reader = teammateById.get(receipt.member_id);
      if (!reader) continue;

      let targetMsgId = receipt.last_read_message_id;
      if (!targetMsgId || !messages.some((m) => m.id === targetMsgId)) {
        // Fallback: latest message at or before last_read_at
        const readTs = new Date(receipt.last_read_at).getTime();
        for (let i = messages.length - 1; i >= 0; i--) {
          if (new Date(messages[i].created_at).getTime() <= readTs) {
            targetMsgId = messages[i].id;
            break;
          }
        }
      }
      const key = targetMsgId || latestMsgId;
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(reader);
    }
    return map;
  }, [readReceipts, messages, currentMember, teammateById]);

  const activeTypingNames = useMemo(
    () => Object.values(typingUsers).map((u) => u.memberName),
    [typingUsers]
  );

  return (
    <div className="flex-1 min-h-0 flex bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden">
      {/* LEFT SIDEBAR: Group Channels & 1-on-1 DMs */}
      <aside
        className={`${
          mobileShowThread ? "hidden md:flex" : "flex"
        } w-full md:w-72 lg:w-80 flex-shrink-0 flex-col bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] min-h-0`}
      >
        {/* Sidebar Header + Search */}
        <div className="p-4 border-b border-[var(--border-subtle)] space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#243354] dark:text-[#D9B68F]" />
              <span>Team Chat</span>
            </h1>
            <button
              type="button"
              onClick={() => setNewGroupOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Group
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              placeholder="Search channels or teammates..."
              className="w-full pl-8 pr-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#D9B68F]"
            />
          </div>
        </div>

        {/* Channels & DMs list */}
        <div className="flex-1 overflow-y-auto p-3 space-y-5">
          {loadingChannels ? (
            <div className="py-10 flex flex-col items-center gap-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
              <Loader2 className="w-5 h-5 animate-spin text-[#243354] dark:text-[#D9B68F]" />
              <span>Loading conversations...</span>
            </div>
          ) : (
            <>
              {/* TEAMS (grouped channels) */}
              <div>
                <div className="px-2 pb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                    Teams
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setTeamModalState({ open: true, mode: "create", team: null })
                    }
                    className="p-0.5 rounded text-[#64748B] hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] cursor-pointer"
                    title="Create Team"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {filteredTeams.length === 0 ? (
                    <div className="px-2 py-1.5 text-[11px] text-[#94A3B8]">
                      No teams yet. Create a team to group channels.
                    </div>
                  ) : (
                    filteredTeams.map((team) => {
                      const isCollapsed = Boolean(collapsedTeamIds[team.id]);
                      const teamChannels = channelsByTeamId.get(team.id) || [];
                      return (
                        <div key={team.id} className="space-y-0.5">
                          <div className="group flex items-center justify-between gap-1 px-2 py-1.5 rounded-xl hover:bg-[#F5EBE0]/40 dark:hover:bg-[#243354]/40">
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedTeamIds((prev) => ({
                                  ...prev,
                                  [team.id]: !prev[team.id],
                                }))
                              }
                              className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              {isCollapsed ? (
                                <ChevronRight className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1] flex-shrink-0" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1] flex-shrink-0" />
                              )}
                              <FolderKanban className="w-3.5 h-3.5 text-[#243354] dark:text-[#D9B68F] flex-shrink-0" />
                              <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {team.name}
                              </span>
                              <span className="text-[10px] font-semibold text-[#64748B] dark:text-[#94A3B8]">
                                ({team.member_count ?? team.member_ids?.length ?? 0})
                              </span>
                            </button>

                            <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                              <button
                                type="button"
                                onClick={() => {
                                  setNewGroupTeamId(team.id);
                                  setNewGroupOpen(true);
                                }}
                                className="p-1 rounded-md text-[#64748B] hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] cursor-pointer"
                                title={`Add channel to ${team.name}`}
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTeamModalState({
                                    open: true,
                                    mode: "edit",
                                    team,
                                  })
                                }
                                className="p-1 rounded-md text-[#64748B] hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] cursor-pointer"
                                title={`Manage ${team.name}`}
                              >
                                <Settings className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          {!isCollapsed && (
                            <div className="pl-4 space-y-0.5">
                              {teamChannels.length === 0 ? (
                                <div className="px-3 py-1 text-[11px] text-[#94A3B8]">
                                  No channels in this team
                                </div>
                              ) : (
                                teamChannels.map((ch) => {
                                  const isActive = ch.id === activeChannelId;
                                  const unread = ch.unread_count || 0;
                                  const mentionCount = ch.unread_mention_count || 0;
                                  return (
                                    <button
                                      key={ch.id}
                                      type="button"
                                      onClick={() => selectChannel(ch.id)}
                                      className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                                        isActive
                                          ? "bg-[#F5EBE0] text-[#243354] font-bold dark:bg-[#243354] dark:text-[#D9B68F]"
                                          : "text-[#475569] hover:bg-[#F5EBE0]/50 hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:bg-[#243354]/60 dark:hover:text-[#F8FAFC] font-medium"
                                      }`}
                                    >
                                      <span className="flex items-center gap-2 min-w-0">
                                        <Hash className="w-3.5 h-3.5 flex-shrink-0 opacity-80" />
                                        <span className="truncate">{ch.name}</span>
                                      </span>

                                      <span className="flex items-center gap-1 flex-shrink-0">
                                        {mentionCount > 0 && (
                                          <span
                                            title={`${mentionCount} unread mention${mentionCount === 1 ? "" : "s"}`}
                                            className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#D9B68F] text-[#243354]"
                                          >
                                            @{mentionCount > 1 ? mentionCount : ""}
                                          </span>
                                        )}
                                        {unread > 0 && (
                                          <span className="px-1.5 py-0.5 min-w-[20px] text-center rounded-full text-[10px] font-bold bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A]">
                                            {unread > 99 ? "99+" : unread}
                                          </span>
                                        )}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Group Channels */}
              <div>
                <div className="px-2 pb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                    Group Channels
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setNewGroupTeamId("");
                      setNewGroupOpen(true);
                    }}
                    className="p-0.5 rounded text-[#64748B] hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] cursor-pointer"
                    title="Create Group Channel"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1">
                  {ungroupedGroupChannels.length === 0 ? (
                    <div className="px-2 py-2 text-xs text-[#94A3B8]">
                      No matching group channels.
                    </div>
                  ) : (
                    ungroupedGroupChannels.map((ch) => {
                      const isActive = ch.id === activeChannelId;
                      const unread = ch.unread_count || 0;
                      const mentionCount = ch.unread_mention_count || 0;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => selectChannel(ch.id)}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                            isActive
                              ? "bg-[#F5EBE0] text-[#243354] font-bold dark:bg-[#243354] dark:text-[#D9B68F]"
                              : "text-[#475569] hover:bg-[#F5EBE0]/50 hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:bg-[#243354]/60 dark:hover:text-[#F8FAFC] font-medium"
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Hash className="w-3.5 h-3.5 flex-shrink-0 opacity-80" />
                            <span className="truncate">{ch.name}</span>
                          </span>

                          <span className="flex items-center gap-1 flex-shrink-0">
                            {mentionCount > 0 && (
                              <span
                                title={`${mentionCount} unread mention${mentionCount === 1 ? "" : "s"}`}
                                className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#D9B68F] text-[#243354]"
                              >
                                @{mentionCount > 1 ? mentionCount : ""}
                              </span>
                            )}
                            {unread > 0 && (
                              <span className="px-1.5 py-0.5 min-w-[20px] text-center rounded-full text-[10px] font-bold bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A]">
                                {unread > 99 ? "99+" : unread}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* 1-on-1 Private Chats */}
              <div>
                <div className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Direct Messages
                </div>

                <div className="space-y-1">
                  {otherTeammates.length === 0 ? (
                    <div className="px-2 py-2 text-xs text-[#94A3B8]">
                      No teammates available yet.
                    </div>
                  ) : (
                    otherTeammates.map((teammate) => {
                      const dmChannel = directChannelByPeerId.get(teammate.id);
                      const isActive =
                        dmChannel && dmChannel.id === activeChannelId;
                      const unread = dmChannel?.unread_count || 0;
                      const displayName =
                        teammate.display_name || teammate.email.split("@")[0];

                      return (
                        <button
                          key={teammate.id}
                          type="button"
                          onClick={() => void handleSelectTeammate(teammate)}
                          className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                            isActive
                              ? "bg-[#F5EBE0] text-[#243354] font-bold dark:bg-[#243354] dark:text-[#D9B68F]"
                              : "text-[#475569] hover:bg-[#F5EBE0]/50 hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:bg-[#243354]/60 dark:hover:text-[#F8FAFC] font-medium"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="relative flex-shrink-0">
                              <div className="w-7 h-7 rounded-lg bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] text-[11px] font-bold flex items-center justify-center">
                                {getInitials(displayName)}
                              </div>
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--bg-surface)] ${onlineDotClass(
                                  teammate.online_status
                                )}`}
                                title={onlineLabel(teammate.online_status)}
                              />
                            </div>

                            <div className="min-w-0">
                              <div className="truncate leading-tight">
                                {displayName}
                              </div>
                              <div className="text-[10px] opacity-75 truncate leading-tight mt-0.5">
                                {teammate.job_title ||
                                  onlineLabel(teammate.online_status)}
                              </div>
                            </div>
                          </div>

                          {unread > 0 && (
                            <span className="px-1.5 py-0.5 min-w-[20px] text-center rounded-full text-[10px] font-bold bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A]">
                              {unread > 99 ? "99+" : unread}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* RIGHT PANE: Active Conversation */}
      <section
        onDragEnter={(e) => {
          if (!activeChannel || editingMessage) return;
          if (!e.dataTransfer?.types?.includes("Files")) return;
          e.preventDefault();
          dragCounterRef.current += 1;
          setIsDraggingFile(true);
        }}
        onDragOver={(e) => {
          if (!activeChannel || editingMessage) return;
          if (!e.dataTransfer?.types?.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }}
        onDragLeave={(e) => {
          if (!activeChannel || editingMessage) return;
          if (!e.dataTransfer?.types?.includes("Files")) return;
          e.preventDefault();
          dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
          if (dragCounterRef.current === 0) {
            setIsDraggingFile(false);
          }
        }}
        onDrop={(e) => {
          if (!activeChannel || editingMessage) return;
          if (!e.dataTransfer?.files?.length) return;
          e.preventDefault();
          dragCounterRef.current = 0;
          setIsDraggingFile(false);
          handleSelectAttachmentFile(e.dataTransfer.files[0]);
        }}
        className={`relative ${
          mobileShowThread ? "flex" : "hidden md:flex"
        } flex-1 min-w-0 min-h-0 flex-col bg-[var(--bg-canvas)]`}
      >
        {/* Drag & Drop File Overlay */}
        {isDraggingFile && activeChannel && (
          <div className="absolute inset-3 z-40 rounded-2xl border-2 border-dashed border-[#243354] dark:border-[#D9B68F] bg-[#F5EBE0]/90 dark:bg-[#0F172A]/90 backdrop-blur-xs flex flex-col items-center justify-center gap-3 pointer-events-none">
            <div className="w-14 h-14 rounded-2xl bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] flex items-center justify-center shadow-lg">
              <UploadCloud className="w-7 h-7" />
            </div>
            <div className="text-center px-4">
              <p className="text-sm font-extrabold text-[var(--text-primary)]">
                Drop file to attach to{" "}
                {activeChannel.type === "group"
                  ? `#${activeChannel.name}`
                  : activePeer?.display_name || "this chat"}
              </p>
              <p className="text-xs text-[#475569] dark:text-[#CBD5E1] mt-1">
                Up to 25MB — images, PDFs, documents, and text files supported
              </p>
            </div>
          </div>
        )}
        {/* Error / Setup Banner */}
        {(errorMsg || tableMissing) && (
          <div className="m-3 mb-0 p-3.5 rounded-xl border bg-amber-50 border-amber-200 text-amber-950 dark:bg-amber-950/40 dark:border-amber-800/70 dark:text-amber-200 flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-bold">
                {tableMissing ? "Chat Database Migration Required: " : "Notice: "}
              </span>
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              aria-label="Dismiss alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Channel Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-4 flex-shrink-0">
          {activeChannel ? (
            <>
              <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileShowThread(false)}
                className="md:hidden p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-primary)] cursor-pointer"
                aria-label="Back to channels"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="md:hidden p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-primary)] cursor-pointer"
                  aria-label="Back to channels"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {activeChannel.type === "group" ? (
                  <>
                    <div className="w-9 h-9 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center flex-shrink-0">
                      <Hash className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                          #{activeChannel.name}
                        </h2>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[#64748B] dark:text-[#CBD5E1]">
                          <Users className="w-3 h-3" />
                          {activeChannel.member_count ||
                            activeChannel.member_ids?.length ||
                            1}
                        </span>
                      </div>
                      {activeChannel.description && (
                        <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] truncate">
                          {activeChannel.description}
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="relative flex-shrink-0">
                      <div className="w-9 h-9 rounded-xl bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] font-bold text-xs flex items-center justify-center">
                        {getInitials(
                          activePeer?.display_name || activePeer?.email
                        )}
                      </div>
                      {activePeer && (
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--bg-surface)] ${onlineDotClass(
                            activePeer.online_status
                          )}`}
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                        {activePeer?.display_name ||
                          activePeer?.email.split("@")[0] ||
                          "Direct Message"}
                      </h2>
                      <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] truncate">
                        {activePeer?.job_title ||
                          activePeer?.role?.replace("_", " ") ||
                          "Team Member"}{" "}
                        &bull;{" "}
                        {activePeer
                          ? activePeer.online_status === "offline" &&
                            activePeer.last_seen_at
                            ? `Last seen ${formatMessageTime(
                                activePeer.last_seen_at
                              )}`
                            : onlineLabel(activePeer.online_status)
                          : "Offline"}
                      </p>
                    </div>
                  </>
                )}
              </div>

              {activeChannel.type === "group" && (
                <button
                  type="button"
                  onClick={() => setManageChannelOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#D9B68F] transition-colors cursor-pointer flex-shrink-0"
                  title="Manage channel members & settings"
                >
                  <Users className="w-3.5 h-3.5 text-[#243354] dark:text-[#D9B68F]" />
                  <span className="hidden sm:inline">Manage</span>
                </button>
              )}
              </div>

              <button
                type="button"
                disabled={startingCall}
                onClick={() => void handleStartVideoCall()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#243354] hover:bg-[#1B2742] text-[#D9B68F] dark:bg-[#D9B68F] dark:hover:bg-[#c59b6d] dark:text-[#0F172A] shadow-2xs transition-colors cursor-pointer disabled:opacity-50 flex-shrink-0"
                title="Start a Jitsi video call in this conversation"
              >
                {startingCall ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Video className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {startingCall ? "Starting..." : "Start Video Call"}
                </span>
              </button>
            </>
          ) : (
            <div className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
              Select a channel or teammate to start messaging
            </div>
          )}
        </div>

        {/* Message Timeline */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-1">
          {loadingMessages ? (
            <div className="h-full flex flex-col items-center justify-center text-xs text-[#64748B] dark:text-[#CBD5E1]">
              <Loader2 className="w-6 h-6 animate-spin text-[#243354] dark:text-[#D9B68F] mb-2" />
              <span>Loading messages...</span>
            </div>
          ) : !activeChannel ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#64748B] dark:text-[#CBD5E1]">
              <MessageSquare className="w-10 h-10 opacity-30 mb-2" />
              <p className="font-semibold">No channel selected</p>
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-xs text-[#64748B] dark:text-[#CBD5E1]">
              <div className="w-12 h-12 rounded-2xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center mb-3">
                {activeChannel.type === "group" ? (
                  <Hash className="w-6 h-6" />
                ) : (
                  <MessageSquare className="w-6 h-6" />
                )}
              </div>
              <p className="font-bold text-sm text-[var(--text-primary)]">
                {activeChannel.type === "group"
                  ? `Welcome to #${activeChannel.name}`
                  : `Start a conversation with ${
                      activePeer?.display_name || "your teammate"
                    }`}
              </p>
              <p className="mt-1 opacity-80">
                Send the first message below to kick off real-time collaboration.
              </p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const showDateDivider =
                !prevMsg ||
                new Date(prevMsg.created_at).toDateString() !==
                  new Date(msg.created_at).toDateString();

              const isGrouped =
                !showDateDivider &&
                Boolean(prevMsg) &&
                prevMsg!.sender_id === msg.sender_id &&
                !msg.reply_to_id &&
                new Date(msg.created_at).getTime() -
                  new Date(prevMsg!.created_at).getTime() <
                  5 * 60 * 1000;

              const isOwn =
                Boolean(currentMember) && msg.sender_id === currentMember!.id;
              const isDeleted = Boolean(msg.deleted_at);
              const isHighlighted = highlightedMsgId === msg.id;
              const seenReaders = seenByMessageId.get(msg.id) || [];
              const senderName = msg.sender_name || "Team Member";

              return (
                <React.Fragment key={msg.id}>
                  {showDateDivider && (
                    <div className="flex items-center gap-3 py-3">
                      <div className="flex-1 h-px bg-[var(--border-subtle)]" />
                      <span className="text-[11px] font-bold text-[#64748B] dark:text-[#CBD5E1] px-2.5 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                        {formatDateDivider(msg.created_at)}
                      </span>
                      <div className="flex-1 h-px bg-[var(--border-subtle)]" />
                    </div>
                  )}

                  <div
                    ref={(el) => {
                      messageNodeRefs.current[msg.id] = el;
                    }}
                    className={`group relative flex items-start gap-3 px-3 py-1.5 rounded-xl transition-colors ${
                      isHighlighted
                        ? "bg-[#D9B68F]/25 ring-2 ring-[#D9B68F]"
                        : "hover:bg-[var(--bg-surface)]/80"
                    } ${isGrouped ? "mt-0" : "mt-2"}`}
                  >
                    {/* Avatar or collapsed timestamp gutter */}
                    <div className="w-9 flex-shrink-0 flex justify-center">
                      {!isGrouped ? (
                        <div className="w-9 h-9 rounded-xl bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] font-bold text-xs flex items-center justify-center shadow-2xs">
                          {getInitials(senderName)}
                        </div>
                      ) : (
                        <span className="text-[10px] text-[#94A3B8] opacity-0 group-hover:opacity-100 pt-1">
                          {formatMessageTime(msg.created_at)}
                        </span>
                      )}
                    </div>

                    {/* Message Body */}
                    <div className="flex-1 min-w-0">
                      {!isGrouped && (
                        <div className="flex items-baseline gap-2 mb-0.5">
                          <span className="text-xs font-extrabold text-[var(--text-primary)]">
                            {senderName}
                          </span>
                          <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                            {formatMessageTime(msg.created_at)}
                          </span>
                        </div>
                      )}

                      {/* Reply quote preview */}
                      {msg.reply_to && (
                        <button
                          type="button"
                          onClick={() => jumpToMessage(msg.reply_to!.id)}
                          className="mb-1.5 pl-2.5 pr-3 py-1 rounded-lg border-l-2 border-[#D9B68F] bg-[var(--bg-surface)] dark:bg-slate-800/80 text-left flex flex-col max-w-full hover:border-[#243354] dark:hover:border-[#D9B68F] transition-colors cursor-pointer"
                        >
                          <span className="text-[10px] font-bold text-[#243354] dark:text-[#D9B68F]">
                            {msg.reply_to.sender_name || "Teammate"}
                          </span>
                          <span className="text-[11px] text-[#64748B] dark:text-[#CBD5E1] truncate max-w-md">
                            {msg.reply_to.content}
                          </span>
                        </button>
                      )}

                      {/* Message Text or Deleted Placeholder */}
                      {isDeleted ? (
                        <p className="text-xs italic text-[#94A3B8]">
                          This message was deleted
                        </p>
                      ) : (
                        <>
                          {msg.content && (
                            <div className="text-xs sm:text-[13px] text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                              {msg.content}
                              {msg.edited_at && (
                                <span className="ml-1.5 text-[10px] text-[#94A3B8]">
                                  (edited)
                                </span>
                              )}
                            </div>
                        <div className="text-xs sm:text-[13px] text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                          {renderMessageWithMentions(
                            msg.content,
                            enrichedTeammates,
                            currentMember?.id
                          )}
                          {msg.edited_at && (
                            <span className="ml-1.5 text-[10px] text-[#94A3B8]">
                              (edited)
                            </span>
                          )}
                          {(() => {
                            const meetMatch = msg.content.match(
                              /\/organization\/meet\?meetingId=[a-zA-Z0-9-]+(?:&autoJoin=1)?/
                            );
                            if (!meetMatch) return null;
                            return (
                              <div className="mt-2">
                                <Link
                                  href={meetMatch[0]}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#0057FF] hover:bg-[#0046CC] text-white shadow-2xs transition-colors"
                                >
                                  <Video className="w-3.5 h-3.5" />
                                  <span>Join Video Call</span>
                                </Link>
                              </div>
                            );
                          })()}
                        </div>

                          {/* File Attachment Card & Inline Image Thumbnail */}
                          {(msg.attachment_name || msg.attachment_url || msg.attachment_path) && (
                            (() => {
                              const attName = msg.attachment_name || "Attachment";
                              const attKind = getAttachmentKind(
                                msg.attachment_type,
                                attName
                              );
                              const previewUrl = getMessageAttachmentUrl(msg, false);
                              const downloadUrl = getMessageAttachmentUrl(msg, true);
                              const canPreview =
                                Boolean(previewUrl) &&
                                (attKind === "image" ||
                                  attKind === "pdf" ||
                                  attKind === "text");
                              const sizeLabel = formatFileSize(msg.attachment_size);

                              return (
                                <div className={`${msg.content ? "mt-2" : "mt-0.5"} space-y-2 max-w-sm`}>
                                  {attKind === "image" && previewUrl && (
                                    <button
                                      type="button"
                                      onClick={() => void handleOpenPreview(msg)}
                                      className="block rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:opacity-95 transition-opacity cursor-pointer"
                                      title={`Preview ${attName}`}
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={previewUrl}
                                        alt={attName}
                                        className="max-h-52 max-w-full object-contain"
                                      />
                                    </button>
                                  )}

                                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xs">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="w-9 h-9 rounded-lg bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center flex-shrink-0">
                                        {attKind === "image" ? (
                                          <ImageIcon className="w-4 h-4" />
                                        ) : attKind === "pdf" || attKind === "text" ? (
                                          <FileText className="w-4 h-4" />
                                        ) : (
                                          <FileIcon className="w-4 h-4" />
                                        )}
                                      </div>

                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                                          {attName}
                                        </p>
                                        <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8] truncate">
                                          {sizeLabel || "File attachment"}
                                          {msg.edited_at && !msg.content ? " • (edited)" : ""}
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex items-center gap-1 flex-shrink-0">
                                      {canPreview && (
                                        <button
                                          type="button"
                                          onClick={() => void handleOpenPreview(msg)}
                                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--bg-canvas)] hover:bg-[#F5EBE0] text-[var(--text-primary)] dark:hover:bg-[#243354] border border-[var(--border-subtle)] transition-colors cursor-pointer"
                                          title={`Preview ${attName}`}
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          <span className="hidden sm:inline">Preview</span>
                                        </button>
                                      )}

                                      {downloadUrl && (
                                        <a
                                          href={downloadUrl}
                                          download={attName}
                                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold bg-[#243354] hover:bg-[#1B2742] text-[#D9B68F] dark:bg-[#D9B68F] dark:hover:bg-[#c59b6d] dark:text-[#0F172A] transition-colors"
                                          title={`Download ${attName}`}
                                        >
                                          <Download className="w-3.5 h-3.5" />
                                          <span className="hidden sm:inline">Download</span>
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })()
                          )}
                        </>
                      )}

                      {/* Emoji Reaction Pills */}
                      {!isDeleted &&
                        msg.reactions &&
                        msg.reactions.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {msg.reactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={() =>
                                  void handleToggleReaction(msg.id, r.emoji)
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                                  r.reacted_by_me
                                    ? "bg-[#F5EBE0] border-[#D9B68F] text-[#243354] dark:bg-[#243354] dark:border-[#D9B68F] dark:text-[#D9B68F]"
                                    : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#D9B68F]"
                                }`}
                              >
                                <span>{r.emoji}</span>
                                <span>{r.count}</span>
                              </button>
                            ))}
                          </div>
                        )}

                      {/* Read Receipts ("Seen") */}
                      {seenReaders.length > 0 && (
                        <div className="flex items-center gap-1.5 mt-1 text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                          <CheckCheck className="w-3 h-3 text-[#22C55E]" />
                          <span>
                            Seen by{" "}
                            {seenReaders
                              .map(
                                (r) => r.display_name || r.email.split("@")[0]
                              )
                              .join(", ")}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Hover Action Toolbar */}
                    {!isDeleted && (
                      <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg p-0.5 shadow-sm relative">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMessage(null);
                            setReplyTo(msg);
                            textareaRef.current?.focus();
                          }}
                          className="p-1.5 rounded-md text-[#64748B] hover:text-[#243354] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] dark:hover:bg-[#243354] cursor-pointer"
                          title="Reply"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setOpenPickerForMsgId((prev) =>
                              prev === msg.id ? null : msg.id
                            )
                          }
                          className="p-1.5 rounded-md text-[#64748B] hover:text-[#243354] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] dark:hover:bg-[#243354] cursor-pointer"
                          title="Add reaction"
                        >
                          <SmilePlus className="w-3.5 h-3.5" />
                        </button>

                        {isOwn && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTo(null);
                                setEditingMessage(msg);
                                setComposerText(msg.content);
                                textareaRef.current?.focus();
                              }}
                              className="p-1.5 rounded-md text-[#64748B] hover:text-[#243354] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] dark:hover:bg-[#243354] cursor-pointer"
                              title="Edit message"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleDeleteMessage(msg.id)}
                              className="p-1.5 rounded-md text-[#64748B] hover:text-red-600 hover:bg-red-50 dark:text-[#CBD5E1] dark:hover:text-red-400 dark:hover:bg-red-950/40 cursor-pointer"
                              title="Delete message"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}

                        {openPickerForMsgId === msg.id && (
                          <div className="absolute right-0 top-full mt-1 z-30 flex items-center gap-1 px-2 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl">
                            {QUICK_EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() =>
                                  void handleToggleReaction(msg.id, emoji)
                                }
                                className="w-7 h-7 rounded-lg hover:bg-[#F5EBE0] dark:hover:bg-[#243354] flex items-center justify-center text-sm cursor-pointer"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </React.Fragment>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Typing Indicator Bar */}
        {activeTypingNames.length > 0 && (
          <div className="px-6 py-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#CBD5E1] flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D9B68F] animate-bounce" />
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#D9B68F] animate-bounce"
                style={{ animationDelay: "150ms" }}
              />
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#D9B68F] animate-bounce"
                style={{ animationDelay: "300ms" }}
              />
            </span>
            <span>
              {activeTypingNames.join(", ")}{" "}
              {activeTypingNames.length === 1 ? "is" : "are"} typing...
            </span>
          </div>
        )}

        {/* Composer Area */}
        {activeChannel && (
          <div className="p-3 sm:p-4 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex-shrink-0">
            {/* Active Reply or Edit Banner */}
            {(replyTo || editingMessage) && (
              <div className="mb-2 px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {editingMessage ? (
                    <Pencil className="w-3.5 h-3.5 text-[#D9B68F] flex-shrink-0" />
                  ) : (
                    <Reply className="w-3.5 h-3.5 text-[#D9B68F] flex-shrink-0" />
                  )}
                  <div className="min-w-0 truncate">
                    <span className="font-bold text-[var(--text-primary)]">
                      {editingMessage
                        ? "Editing message"
                        : `Replying to ${replyTo?.sender_name || "Teammate"}`}
                    </span>
                    <span className="ml-2 text-[#64748B] dark:text-[#CBD5E1]">
                      {editingMessage ? editingMessage.content : replyTo?.content}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyTo(null);
                    if (editingMessage) {
                      setEditingMessage(null);
                      setComposerText("");
                    }
                  }}
                  className="p-1 rounded-md text-[#64748B] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Cancel reply or edit"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus-within:border-[#D9B68F] rounded-2xl p-2 space-y-2">
              {/* Pending Attachment Chip */}
              {pendingFile && !editingMessage && (
                <div className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center flex-shrink-0">
                      {getAttachmentKind(pendingFile.type, pendingFile.name) === "image" ? (
                        <ImageIcon className="w-4 h-4" />
                      ) : getAttachmentKind(pendingFile.type, pendingFile.name) === "pdf" ||
                        getAttachmentKind(pendingFile.type, pendingFile.name) === "text" ? (
                        <FileText className="w-4 h-4" />
                      ) : (
                        <FileIcon className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {pendingFile.name}
                      </p>
                      <p className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                        {formatFileSize(pendingFile.size)}
                        {uploadingFile ? " • Uploading..." : " • Ready to send"}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={sending || uploadingFile}
                    onClick={() => {
                      setPendingFile(null);
                      if (fileInputRef.current) fileInputRef.current.value = "";
                    }}
                    className="p-1 rounded-lg text-[#64748B] hover:text-red-600 hover:bg-red-50 dark:text-[#CBD5E1] dark:hover:text-red-400 dark:hover:bg-red-950/40 cursor-pointer disabled:opacity-40"
                    aria-label="Remove attachment"
                    title="Remove attachment"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <div className="flex items-end gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    handleSelectAttachmentFile(selected);
                  }}
                />

                <button
                  type="button"
                  disabled={Boolean(editingMessage) || sending || uploadingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 rounded-xl text-[#475569] hover:text-[#243354] hover:bg-[#F5EBE0]/70 dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] dark:hover:bg-[#243354] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex-shrink-0"
                  aria-label="Attach file"
                  title={
                    editingMessage
                      ? "Finish editing before attaching a file"
                      : "Attach file (up to 25MB) or drag & drop"
                  }
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={composerText}
                  onChange={(e) => {
                    setComposerText(e.target.value);
                    emitTyping(e.target.value.trim().length > 0);
                  }}
                  onKeyDown={(e) => {
            <div className="relative">
              {/* @Mention Autocomplete Dropdown */}
              {mentionMenu.open && mentionCandidates.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Mention teammate"
                  className="absolute left-0 right-0 bottom-full mb-2 z-40 max-w-sm rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
                >
                  <div className="px-3 py-1.5 bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                    <AtSign className="w-3 h-3 text-[#D9B68F]" />
                    <span>Mention Teammate</span>
                  </div>
                  <div className="max-h-52 overflow-y-auto p-1.5 space-y-0.5">
                    {mentionCandidates.map((candidate, idx) => {
                      const label =
                        candidate.display_name ||
                        candidate.email.split("@")[0];
                      const active = idx === mentionMenu.activeIndex;
                      return (
                        <button
                          key={candidate.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            insertMention(candidate);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
                            active
                              ? "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]"
                              : "text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="w-6 h-6 rounded-lg bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] text-[10px] font-bold flex items-center justify-center flex-shrink-0">
                              {getInitials(label)}
                            </span>
                            <span className="font-bold truncate">{label}</span>
                          </span>
                          <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                            {candidate.email}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-end gap-2 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] focus-within:border-[#D9B68F] rounded-2xl p-2">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={composerText}
                  onChange={(e) =>
                    handleComposerChange(
                      e.target.value,
                      e.target.selectionStart
                    )
                  }
                  onKeyDown={(e) => {
                    if (mentionMenu.open && mentionCandidates.length > 0) {
                      if (e.key === "ArrowDown") {
                        e.preventDefault();
                        setMentionMenu((prev) => ({
                          ...prev,
                          activeIndex:
                            (prev.activeIndex + 1) % mentionCandidates.length,
                        }));
                        return;
                      }
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        setMentionMenu((prev) => ({
                          ...prev,
                          activeIndex:
                            (prev.activeIndex - 1 + mentionCandidates.length) %
                            mentionCandidates.length,
                        }));
                        return;
                      }
                      if (e.key === "Enter" || e.key === "Tab") {
                        e.preventDefault();
                        const chosen =
                          mentionCandidates[mentionMenu.activeIndex] ||
                          mentionCandidates[0];
                        if (chosen) insertMention(chosen);
                        return;
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        setMentionMenu((prev) => ({ ...prev, open: false }));
                        return;
                      }
                    }
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendOrEdit();
                    }
                  }}
                  placeholder={
                    activeChannel.type === "group"
                      ? `Message #${activeChannel.name}... (or drop a file)`
                      : `Message ${
                          activePeer?.display_name || "teammate"
                        }... (or drop a file)`
                  }
                  className="flex-1 bg-transparent px-1 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[#94A3B8] focus:outline-none resize-none max-h-36"
                />

                <button
                  type="button"
                  disabled={
                    editingMessage
                      ? !composerText.trim() || sending
                      : (!composerText.trim() && !pendingFile) || sending || uploadingFile
                  }
                      ? `Message #${activeChannel.name}... (Type @ to mention, Enter to send)`
                      : `Message ${
                          activePeer?.display_name || "teammate"
                        }... (Type @ to mention, Enter to send)`
                  }
                  className="flex-1 bg-transparent px-2 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[#94A3B8] focus:outline-none resize-none max-h-36"
                />
                <button
                  type="button"
                  disabled={!composerText.trim() || sending}
                  onClick={() => void handleSendOrEdit()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#243354] hover:bg-[#1B2742] text-[#D9B68F] dark:bg-[#D9B68F] dark:hover:bg-[#c59b6d] dark:text-[#0F172A] font-bold text-xs disabled:opacity-40 transition-colors cursor-pointer flex-shrink-0"
                  title={editingMessage ? "Save edit" : "Send message"}
                >
                  {sending || uploadingFile ? (
                  {sending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : editingMessage ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {uploadingFile
                      ? "Uploading..."
                      : editingMessage
                      ? "Save"
                      : "Send"}
                    {editingMessage ? "Save" : "Send"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* + New Group Channel Modal */}
      {newGroupOpen && (
        <div
          onClick={() => setNewGroupOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Create new group channel"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Hash className="w-4 h-4 text-[#D9B68F]" />
                Create Group Channel
              </h2>
              <button
                type="button"
                onClick={() => setNewGroupOpen(false)}
                className="p-1 rounded-md text-[#CBD5E1] hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateGroup}
              className="p-6 overflow-y-auto flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Channel Name *
                </label>
                <input
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. engineering-sync"
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Description
                </label>
                <input
                  type="text"
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="What is this channel for?"
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Team (Optional)
                </label>
                <select
                  value={newGroupTeamId}
                  onChange={(e) => setNewGroupTeamId(e.target.value)}
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                >
                  <option value="">No Team (Group Channels)</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Add Active Teammates
                </label>
                <div className="max-h-48 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                  {enrichedTeammates.filter(
                    (t) =>
                      t.status === "active" &&
                      (!currentMember || t.id !== currentMember.id)
                  ).length === 0 ? (
                    <p className="text-xs text-[#94A3B8] p-2">
                      No other active teammates in organization yet.
                    </p>
                  ) : (
                    enrichedTeammates
                      .filter(
                        (t) =>
                          t.status === "active" &&
                          (!currentMember || t.id !== currentMember.id)
                      )
                      .map((t) => {
                        const checked = selectedMemberIds.includes(t.id);
                        return (
                          <label
                            key={t.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-[var(--bg-surface)] cursor-pointer text-xs"
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedMemberIds((prev) =>
                                    prev.includes(t.id)
                                      ? prev.filter((id) => id !== t.id)
                                      : [...prev, t.id]
                                  )
                                }
                                className="w-4 h-4 rounded accent-[#243354] dark:accent-[#D9B68F]"
                              />
                              <span className="font-semibold truncate">
                                {t.display_name || t.email.split("@")[0]}
                              </span>
                            </span>
                            <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                              {t.email}
                            </span>
                          </label>
                        );
                      })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setNewGroupOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1] hover:bg-[var(--bg-canvas)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingGroup || !groupName.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {creatingGroup && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>{creatingGroup ? "Creating..." : "Create Channel"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attachment Preview Modal (Images, PDFs, Text Files) */}
      {previewAttachment && (
        <div
          onClick={() => setPreviewAttachment(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewAttachment.attachment_name || "file"}`}
        >
          {(() => {
            const attName = previewAttachment.attachment_name || "Attachment";
            const attKind = getAttachmentKind(
              previewAttachment.attachment_type,
              attName
            );
            const previewUrl = getMessageAttachmentUrl(previewAttachment, false);
            const downloadUrl = getMessageAttachmentUrl(previewAttachment, true);

            return (
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-4xl bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[90vh]"
              >
                {/* Modal Header */}
                <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 bg-[var(--bg-surface)]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center flex-shrink-0">
                      {attKind === "image" ? (
                        <ImageIcon className="w-4 h-4" />
                      ) : attKind === "pdf" || attKind === "text" ? (
                        <FileText className="w-4 h-4" />
                      ) : (
                        <FileIcon className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                        {attName}
                      </h3>
                      <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {formatFileSize(previewAttachment.attachment_size) || "File attachment"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {downloadUrl && (
                      <a
                        href={downloadUrl}
                        download={attName}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-[#243354] hover:bg-[#1B2742] text-[#D9B68F] dark:bg-[#D9B68F] dark:hover:bg-[#c59b6d] dark:text-[#0F172A] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewAttachment(null)}
                      className="p-2 rounded-xl text-[#64748B] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] border border-transparent hover:border-[var(--border-subtle)] cursor-pointer"
                      aria-label="Close preview"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Modal Content */}
                <div className="p-4 sm:p-6 overflow-auto flex-1 bg-[var(--bg-canvas)] flex items-center justify-center min-h-[280px]">
                  {attKind === "image" && previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={previewUrl}
                      alt={attName}
                      className="max-w-full max-h-[70vh] object-contain rounded-xl border border-[var(--border-subtle)] shadow-sm"
                    />
                  ) : attKind === "pdf" && previewUrl ? (
                    <iframe
                      src={previewUrl}
                      title={attName}
                      className="w-full h-[70vh] rounded-xl border border-[var(--border-subtle)] bg-white"
                    />
                  ) : attKind === "text" ? (
                    loadingTextPreview ? (
                      <div className="flex flex-col items-center gap-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
                        <Loader2 className="w-6 h-6 animate-spin text-[#243354] dark:text-[#D9B68F]" />
                        <span>Loading text preview...</span>
                      </div>
                    ) : textPreviewError ? (
                      <div className="text-center space-y-2 text-xs text-red-600 dark:text-red-400">
                        <p>{textPreviewError}</p>
                      </div>
                    ) : (
                      <pre className="w-full max-h-[70vh] overflow-auto p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] whitespace-pre-wrap break-words leading-relaxed">
                        {textPreviewContent ?? ""}
                      </pre>
                    )
                  ) : (
                    <div className="text-center space-y-3 py-8">
                      <div className="w-12 h-12 rounded-2xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center mx-auto">
                        <FileIcon className="w-6 h-6" />
                      </div>
                      <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                        Inline preview is not available for this file type.
                      </p>
                      {downloadUrl && (
                        <a
                          href={downloadUrl}
                          download={attName}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download File</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}
      {/* Create / Edit Team Modal */}
      <TeamModal
        open={teamModalState.open}
        mode={teamModalState.mode}
        team={teamModalState.team}
        teammates={enrichedTeammates}
        currentMemberId={currentMember?.id || null}
        isOrgAdmin={isOrgAdmin}
        onClose={() =>
          setTeamModalState({ open: false, mode: "create", team: null })
        }
        onSaved={(savedTeam, action) => {
          setTeams((prev) =>
            action === "created"
              ? [...prev, savedTeam].sort((a, b) => a.name.localeCompare(b.name))
              : prev.map((t) => (t.id === savedTeam.id ? savedTeam : t))
          );
          setCollapsedTeamIds((prev) => ({ ...prev, [savedTeam.id]: false }));
        }}
        onDeleted={(deletedTeamId) => {
          setTeams((prev) => prev.filter((t) => t.id !== deletedTeamId));
          setChannels((prev) =>
            prev.map((ch) =>
              ch.team_id === deletedTeamId ? { ...ch, team_id: null } : ch
            )
          );
        }}
        onTableMissing={(msg) => {
          setTableMissing(true);
          setErrorMsg(msg);
        }}
      />

      {/* Manage Group Channel & Members Modal */}
      <ManageChannelModal
        open={manageChannelOpen}
        channel={activeChannel?.type === "group" ? activeChannel : null}
        teams={teams}
        teammates={enrichedTeammates}
        currentMemberId={currentMember?.id || null}
        isOrgAdmin={isOrgAdmin}
        onClose={() => setManageChannelOpen(false)}
        onUpdated={() => {
          void loadChannels(true);
        }}
        onDeleted={(deletedChannelId) => {
          setChannels((prev) => {
            const next = prev.filter((c) => c.id !== deletedChannelId);
            if (activeChannelId === deletedChannelId) {
              const general = next.find(
                (c) => c.type === "group" && c.name?.toLowerCase() === "general"
              );
              setActiveChannelId(general?.id || next[0]?.id || null);
            }
            return next;
          });
        }}
        onLeft={(leftChannelId) => {
          setChannels((prev) => {
            const next = prev.filter((c) => c.id !== leftChannelId);
            if (activeChannelId === leftChannelId) {
              const general = next.find(
                (c) => c.type === "group" && c.name?.toLowerCase() === "general"
              );
              setActiveChannelId(general?.id || next[0]?.id || null);
            }
            return next;
          });
        }}
      />
    </div>
  );
}

export default function OrganizationChatPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
          Loading team chat...
        </div>
      }
    >
      <OrganizationChatContent />
    </Suspense>
  );
}
