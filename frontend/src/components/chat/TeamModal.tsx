"use client";

import React, { useMemo, useState } from "react";
import { ChatTeammate, OrganizationTeam } from "@/lib/supabase/types";
import {
  AlertTriangle,
  Check,
  FolderKanban,
  Loader2,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";

interface TeamModalProps {
  open: boolean;
  mode: "create" | "edit";
  team: OrganizationTeam | null;
  teammates: ChatTeammate[];
  currentMemberId: string | null;
  isOrgAdmin: boolean;
  onClose: () => void;
  onSaved: (team: OrganizationTeam, action: "created" | "updated") => void;
  onDeleted?: (teamId: string) => void;
  onTableMissing?: (message: string) => void;
}

export function TeamModal(props: TeamModalProps) {
  if (!props.open) return null;
  return (
    <TeamModalContent
      key={`${props.mode}-${props.team?.id || "new"}`}
      {...props}
    />
  );
}

function TeamModalContent({
  mode,
  team,
  teammates,
  currentMemberId,
  isOrgAdmin,
  onClose,
  onSaved,
  onDeleted,
  onTableMissing,
}: TeamModalProps) {
  const [name, setName] = useState(mode === "edit" && team ? team.name || "" : "");
  const [description, setDescription] = useState(
    mode === "edit" && team ? team.description || "" : ""
  );
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(
    mode === "edit" && team
      ? team.member_ids || []
      : currentMemberId
        ? [currentMemberId]
        : []
  );
  const [memberSearch, setMemberSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeTeammates = useMemo(
    () =>
      teammates.filter((t) => {
        if (t.status !== "active") return false;
        if (!memberSearch.trim()) return true;
        const q = memberSearch.trim().toLowerCase();
        const display = (t.display_name || t.email).toLowerCase();
        return display.includes(q) || t.email.toLowerCase().includes(q);
      }),
    [teammates, memberSearch]
  );

  const canManage =
    mode === "create" ||
    isOrgAdmin ||
    team?.my_role === "admin" ||
    (Boolean(currentMemberId) && team?.created_by === currentMemberId);

  const toggleMember = (memberId: string) => {
    if (!canManage) return;
    setSelectedMemberIds((prev) =>
      prev.includes(memberId)
        ? prev.filter((id) => id !== memberId)
        : [...prev, memberId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || saving || !canManage) return;

    setSaving(true);
    setErrorMsg(null);

    try {
      const endpoint =
        mode === "edit" && team
          ? `/api/organization/chat/teams/${team.id}`
          : "/api/organization/chat/teams";
      const method = mode === "edit" ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          description: description.trim(),
          memberIds: selectedMemberIds,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.team) {
        if (json?.tableMissing && onTableMissing) {
          onTableMissing(
            json.error ||
              "Teams table is not initialized yet. Run supabase/schema.sql."
          );
        }
        setErrorMsg(json?.error || "Failed to save team.");
        return;
      }

      onSaved(
        json.team as OrganizationTeam,
        mode === "edit" ? "updated" : "created"
      );
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error saving team."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!team || deleting || !canManage) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/organization/chat/teams/${team.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to delete team.");
        return;
      }
      onDeleted?.(team.id);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error deleting team."
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "edit" ? "Edit Team" : "Create Team"}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[88vh] font-sans"
      >
        <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
          <h2 className="text-sm font-bold flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-[#D9B68F]" />
            {mode === "edit" ? "Manage Team" : "Create New Team"}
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

        <form
          onSubmit={handleSubmit}
          className="p-6 overflow-y-auto flex flex-col gap-4"
        >
          {errorMsg && (
            <div className="p-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-950 dark:bg-amber-950/40 dark:border-amber-800/70 dark:text-amber-200 flex items-start gap-2 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[var(--text-primary)]">
              Team Name *
            </label>
            <input
              type="text"
              required
              disabled={!canManage}
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Engineering, Product Design"
              className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F] disabled:opacity-60"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[var(--text-primary)]">
              Description
            </label>
            <input
              type="text"
              disabled={!canManage}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this team collaborate on?"
              className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F] disabled:opacity-60"
            />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#D9B68F]" />
                Team Members ({selectedMemberIds.length})
              </label>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Filter active teammates..."
                className="w-full pl-8 pr-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#D9B68F]"
              />
            </div>

            <div className="max-h-48 overflow-y-auto space-y-1 p-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              {activeTeammates.length === 0 ? (
                <p className="text-xs text-[#94A3B8] p-2">
                  No active teammates match your search.
                </p>
              ) : (
                activeTeammates.map((t) => {
                  const checked = selectedMemberIds.includes(t.id);
                  const isSelf = t.id === currentMemberId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!canManage}
                      onClick={() => toggleMember(t.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                        checked
                          ? "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]"
                          : "hover:bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border flex-shrink-0 ${
                            checked
                              ? "bg-[#243354] border-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:border-[#D9B68F] dark:text-[#0F172A]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="font-semibold truncate">
                          {t.display_name || t.email.split("@")[0]}
                          {isSelf ? " (You)" : ""}
                        </span>
                      </span>
                      <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate">
                        {t.email}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
            {mode === "edit" && team && canManage ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDelete()}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs cursor-pointer disabled:opacity-60"
                  >
                    {deleting ? (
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
                  Delete Team
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1] hover:bg-[var(--bg-canvas)] cursor-pointer"
              >
                Close
              </button>
              {canManage && (
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {saving
                      ? "Saving..."
                      : mode === "edit"
                        ? "Save Team"
                        : "Create Team"}
                  </span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
