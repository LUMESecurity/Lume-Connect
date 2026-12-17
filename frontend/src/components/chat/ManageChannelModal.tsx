"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChatChannel,
  ChatChannelMember,
  ChatTeammate,
  OrganizationTeam,
} from "@/lib/supabase/types";
import {
  AlertTriangle,
  Hash,
  Loader2,
  LogOut,
  Settings,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";

interface ManageChannelModalProps {
  open: boolean;
  channel: ChatChannel | null;
  teams: OrganizationTeam[];
  teammates: ChatTeammate[];
  currentMemberId: string | null;
  isOrgAdmin: boolean;
  onClose: () => void;
  onUpdated: () => void;
  onDeleted: (channelId: string) => void;
  onLeft: (channelId: string) => void;
}

export function ManageChannelModal(props: ManageChannelModalProps) {
  if (!props.open || !props.channel) return null;
  return (
    <ManageChannelModalContent
      key={props.channel.id}
      {...props}
      channel={props.channel}
    />
  );
}

function ManageChannelModalContent({
  channel,
  teams,
  teammates,
  currentMemberId,
  isOrgAdmin,
  onClose,
  onUpdated,
  onDeleted,
  onLeft,
}: Omit<ManageChannelModalProps, "channel"> & { channel: ChatChannel }) {
  const [activeTab, setActiveTab] = useState<"members" | "settings">("members");
  const [members, setMembers] = useState<ChatChannelMember[]>([]);
  const [canManage, setCanManage] = useState(
    isOrgAdmin || channel.my_role === "admin"
  );
  const [loadingMembers, setLoadingMembers] = useState(true);

  // Add member state
  const [selectedAddIds, setSelectedAddIds] = useState<string[]>([]);
  const [addingMembers, setAddingMembers] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  // Settings state
  const [channelName, setChannelName] = useState(channel.name || "");
  const [channelDesc, setChannelDesc] = useState(channel.description || "");
  const [teamId, setTeamId] = useState<string>(channel.team_id || "");
  const [savingSettings, setSavingSettings] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingChannel, setDeletingChannel] = useState(false);
  const [leavingChannel, setLeavingChannel] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isGeneral =
    (channel.name || "").trim().toLowerCase() === "general";

  const loadMembers = useCallback(async () => {
    setLoadingMembers(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/organization/chat/channels/${channel.id}/members`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to load channel members.");
        return;
      }
      setMembers((json.members as ChatChannelMember[]) || []);
      setCanManage(Boolean(json.canManage || isOrgAdmin));
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error loading members."
      );
    } finally {
      setLoadingMembers(false);
    }
  }, [channel.id, isOrgAdmin]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadMembers();
    });
    return () => {
      active = false;
    };
  }, [loadMembers]);

  const adminCount = useMemo(
    () => members.filter((m) => m.role === "admin").length,
    [members]
  );

  const memberIdSet = useMemo(
    () => new Set(members.map((m) => m.member_id)),
    [members]
  );

  const availableToAdd = useMemo(
    () =>
      teammates.filter(
        (t) => t.status === "active" && !memberIdSet.has(t.id)
      ),
    [teammates, memberIdSet]
  );

  const handleAddMembers = async () => {
    if (!selectedAddIds.length || addingMembers || !canManage) return;
    setAddingMembers(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/organization/chat/channels/${channel.id}/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memberIds: selectedAddIds }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to add members.");
        return;
      }
      setSelectedAddIds([]);
      setSuccessMsg("Members added to channel.");
      await loadMembers();
      onUpdated();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error adding members."
      );
    } finally {
      setAddingMembers(false);
    }
  };

  const handleToggleRole = async (member: ChatChannelMember) => {
    if (!canManage || busyMemberId) return;
    const nextRole = member.role === "admin" ? "member" : "admin";
    setBusyMemberId(member.member_id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/organization/chat/channels/${channel.id}/members`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            memberId: member.member_id,
            role: nextRole,
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to update role.");
        return;
      }
      await loadMembers();
      onUpdated();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error updating role."
      );
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (busyMemberId) return;
    setBusyMemberId(memberId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/organization/chat/channels/${channel.id}/members?memberId=${encodeURIComponent(
          memberId
        )}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to remove member.");
        return;
      }
      if (memberId === currentMemberId) {
        onLeft(channel.id);
        onClose();
        return;
      }
      await loadMembers();
      onUpdated();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error removing member."
      );
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleLeaveChannel = async () => {
    if (!currentMemberId || leavingChannel) return;
    setLeavingChannel(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/organization/chat/channels/${channel.id}/members`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leave: true }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Unable to leave channel.");
        return;
      }
      onLeft(channel.id);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error leaving channel."
      );
    } finally {
      setLeavingChannel(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || savingSettings) return;
    const cleanName = channelName.trim().replace(/^#/, "");
    if (!cleanName) return;

    setSavingSettings(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(
        `/api/organization/chat/channels/${channel.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: isGeneral ? "general" : cleanName,
            description: channelDesc.trim(),
            teamId: teamId || null,
          }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to update channel.");
        return;
      }
      setSuccessMsg("Channel settings updated.");
      onUpdated();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error updating channel."
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDeleteChannel = async () => {
    if (!canManage || isGeneral || deletingChannel) return;
    setDeletingChannel(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/organization/chat/channels/${channel.id}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to delete channel.");
        return;
      }
      onDeleted(channel.id);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error deleting channel."
      );
    } finally {
      setDeletingChannel(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage #${channel.name}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[88vh] font-sans"
      >
        <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
          <h2 className="text-sm font-bold flex items-center gap-2 truncate">
            <Hash className="w-4 h-4 text-[#D9B68F] flex-shrink-0" />
            <span className="truncate">Manage #{channel.name}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[#CBD5E1] hover:text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 border-b border-[var(--border-subtle)] flex items-center gap-2 bg-[var(--bg-canvas)]">
          <button
            type="button"
            onClick={() => setActiveTab("members")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === "members"
                ? "border-[#243354] text-[#243354] dark:border-[#D9B68F] dark:text-[#D9B68F]"
                : "border-transparent text-[#64748B] dark:text-[#CBD5E1] hover:text-[var(--text-primary)]"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Members ({members.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === "settings"
                ? "border-[#243354] text-[#243354] dark:border-[#D9B68F] dark:text-[#D9B68F]"
                : "border-transparent text-[#64748B] dark:text-[#CBD5E1] hover:text-[var(--text-primary)]"
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Channel Settings
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-950 dark:bg-amber-950/40 dark:border-amber-800/70 dark:text-amber-200 flex items-start gap-2 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800/70 dark:text-emerald-200 text-xs font-semibold">
              {successMsg}
            </div>
          )}

          {activeTab === "members" ? (
            <div className="space-y-4">
              {canManage && availableToAdd.length > 0 && (
                <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                      <UserPlus className="w-3.5 h-3.5 text-[#D9B68F]" />
                      Add Active Teammates
                    </span>
                    <button
                      type="button"
                      disabled={selectedAddIds.length === 0 || addingMembers}
                      onClick={() => void handleAddMembers()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-[11px] disabled:opacity-50 cursor-pointer"
                    >
                      {addingMembers && (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      )}
                      Add Selected ({selectedAddIds.length})
                    </button>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {availableToAdd.map((t) => {
                      const checked = selectedAddIds.includes(t.id);
                      return (
                        <label
                          key={t.id}
                          className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-surface)] cursor-pointer text-xs"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedAddIds((prev) =>
                                  prev.includes(t.id)
                                    ? prev.filter((id) => id !== t.id)
                                    : [...prev, t.id]
                                )
                              }
                              className="w-3.5 h-3.5 rounded accent-[#243354] dark:accent-[#D9B68F]"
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
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Channel Members
                </div>

                {loadingMembers ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading members...
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {members.map((m) => {
                      const profile = m.member;
                      const name =
                        profile?.display_name ||
                        profile?.email?.split("@")[0] ||
                        "Teammate";
                      const isSelf = m.member_id === currentMemberId;
                      const isLastAdmin =
                        m.role === "admin" && adminCount <= 1;

                      return (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                                {name}
                                {isSelf ? " (You)" : ""}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  m.role === "admin"
                                    ? "bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A]"
                                    : "bg-[var(--bg-surface)] text-[#64748B] dark:text-[#CBD5E1] border border-[var(--border-subtle)]"
                                }`}
                              >
                                {m.role === "admin" ? "Admin" : "Member"}
                              </span>
                            </div>
                            {profile?.email && (
                              <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                                {profile.email}
                              </div>
                            )}
                          </div>

                          {canManage && (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button
                                type="button"
                                disabled={
                                  busyMemberId === m.member_id || isLastAdmin
                                }
                                onClick={() => void handleToggleRole(m)}
                                title={
                                  isLastAdmin
                                    ? "Cannot demote the last channel admin"
                                    : m.role === "admin"
                                      ? "Demote to member"
                                      : "Promote to admin"
                                }
                                className="p-1.5 rounded-lg text-xs text-[#64748B] hover:text-[#243354] hover:bg-[var(--bg-surface)] dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] disabled:opacity-40 cursor-pointer"
                              >
                                <Shield className="w-3.5 h-3.5" />
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  disabled={
                                    busyMemberId === m.member_id || isLastAdmin
                                  }
                                  onClick={() =>
                                    void handleRemoveMember(m.member_id)
                                  }
                                  title={
                                    isLastAdmin
                                      ? "Cannot remove the last channel admin"
                                      : "Remove from channel"
                                  }
                                  className="p-1.5 rounded-lg text-xs text-[#64748B] hover:text-red-600 hover:bg-red-50 dark:text-[#CBD5E1] dark:hover:text-red-400 dark:hover:bg-red-950/40 disabled:opacity-40 cursor-pointer"
                                >
                                  <UserMinus className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {!isGeneral && (
                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    Leave this group channel anytime.
                  </span>
                  <button
                    type="button"
                    disabled={leavingChannel}
                    onClick={() => void handleLeaveChannel()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 border border-[var(--border-subtle)] cursor-pointer disabled:opacity-50"
                  >
                    {leavingChannel ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogOut className="w-3.5 h-3.5" />
                    )}
                    Leave Channel
                  </button>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Channel Name *
                </label>
                <input
                  type="text"
                  required
                  disabled={!canManage || isGeneral}
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F] disabled:opacity-60"
                />
                {isGeneral && (
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    #general is the organization-wide default channel and cannot
                    be renamed or deleted.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Description
                </label>
                <input
                  type="text"
                  disabled={!canManage}
                  value={channelDesc}
                  onChange={(e) => setChannelDesc(e.target.value)}
                  placeholder="What is this channel for?"
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F] disabled:opacity-60"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Team Grouping
                </label>
                <select
                  disabled={!canManage}
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F] disabled:opacity-60"
                >
                  <option value="">No Team (Group Channels)</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              {canManage && (
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                  {!isGeneral ? (
                    confirmDelete ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deletingChannel}
                          onClick={() => void handleDeleteChannel()}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer disabled:opacity-60"
                        >
                          {deletingChannel ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="px-2 py-2 text-xs text-[#64748B] hover:text-[var(--text-primary)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Channel
                      </button>
                    )
                  ) : (
                    <span />
                  )}

                  <button
                    type="submit"
                    disabled={savingSettings || !channelName.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs disabled:opacity-60 cursor-pointer"
                  >
                    {savingSettings && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>{savingSettings ? "Saving..." : "Save Changes"}</span>
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
