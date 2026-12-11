"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  OrganizationMember,
  OrganizationTask,
  OrgTaskPriority,
  OrgTaskStatus,
  OrgTaskSubtask,
} from "@/lib/supabase/types";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Loader2,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  User,
  X,
} from "lucide-react";

const COLUMNS: { id: OrgTaskStatus; label: string }[] = [
  { id: "not_started", label: "Not Started" },
  { id: "todo", label: "To Do" },
  { id: "in_progress", label: "In Progress" },
  { id: "in_review", label: "In Review" },
  { id: "completed", label: "Completed" },
];

function getInitials(name?: string | null): string {
  const clean = (name || "").trim();
  if (!clean) return "UN";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function PriorityBadge({ priority }: { priority: OrgTaskPriority }) {
  if (priority === "High") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#243354] text-[#F8FAFC] border border-[#243354] dark:bg-[#D9B68F] dark:text-[#0F172A] dark:border-[#D9B68F]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#D9B68F] dark:bg-[#243354]" />
        High
      </span>
    );
  }
  if (priority === "Medium") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/60 dark:bg-[#243354] dark:text-[#D9B68F] dark:border-[#D9B68F]/40">
        <span className="w-1.5 h-1.5 rounded-full bg-[#D9B68F]" />
        Medium
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F1F5F9] text-[#243354] border border-[#E2E8F0] dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700">
      <span className="w-1.5 h-1.5 rounded-full bg-[#94A3B8]" />
      Low
    </span>
  );
}

function OrganizationTasksContent() {
  const searchParams = useSearchParams();
  const requestedTaskId = searchParams.get("taskId");
  const handledTaskParamRef = useRef<string | null>(null);

  const [tasks, setTasks] = useState<OrganizationTask[]>([]);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tableMissing, setTableMissing] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Filters
  const [assigneeFilter, setAssigneeFilter] = useState<string>("All");
  const [priorityFilter, setPriorityFilter] = useState<string>("All");

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newStatus, setNewStatus] = useState<OrgTaskStatus>("todo");
  const [newPriority, setNewPriority] = useState<OrgTaskPriority>("Medium");
  const [newAssigneeId, setNewAssigneeId] = useState<string>("");
  const [newDueDate, setNewDueDate] = useState<string>("");
  const [newSubtaskInput, setNewSubtaskInput] = useState("");
  const [newSubtasks, setNewSubtasks] = useState<OrgTaskSubtask[]>([]);
  const [creating, setCreating] = useState(false);

  // Task Detail Modal state
  const [activeTask, setActiveTask] = useState<OrganizationTask | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState<OrgTaskStatus>("todo");
  const [editPriority, setEditPriority] = useState<OrgTaskPriority>("Medium");
  const [editAssigneeId, setEditAssigneeId] = useState<string>("");
  const [editDueDate, setEditDueDate] = useState<string>("");
  const [editSubtasks, setEditSubtasks] = useState<OrgTaskSubtask[]>([]);
  const [editSubtaskInput, setEditSubtaskInput] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingTask, setDeletingTask] = useState(false);

  // HTML5 Drag & Drop state
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    status: OrgTaskStatus;
    taskId?: string;
    position?: "before" | "after";
  } | null>(null);
  const isDraggingRef = useRef(false);
  const justDraggedRef = useRef(false);

  const loadTasks = useCallback(async (silent = false) => {
    try {
      const res = await fetch("/api/organization/tasks", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (json?.tableMissing) {
          setTableMissing(true);
        }
        setErrorMsg(json?.error || `Failed to load tasks (HTTP ${res.status}).`);
        return;
      }

      setErrorMsg(null);
      setTableMissing(false);
      setTasks((json.tasks as OrganizationTask[]) || []);
      setMembers((json.members as OrganizationMember[]) || []);
      if (json.organizationId) {
        setOrganizationId(json.organizationId);
      }
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error loading tasks."
      );
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadTasks();
    });
    return () => {
      active = false;
    };
  }, [loadTasks]);

  // Auto-clear toast
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3500);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Escape closes modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAddModalOpen(false);
        setActiveTask(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Realtime subscription to organization_tasks scoped by organization_id
  useEffect(() => {
    if (!organizationId || !isSupabaseConfigured()) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`org-tasks:${organizationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "organization_tasks",
          filter: `organization_id=eq.${organizationId}`,
        },
        () => {
          void loadTasks(true);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [organizationId, loadTasks]);

  // Populate edit modal fields when opening a task
  const openTaskModal = useCallback((task: OrganizationTask) => {
    setActiveTask(task);
    setEditTitle(task.title);
    setEditDescription(task.description || "");
    setEditStatus(task.status);
    setEditPriority(task.priority);
    setEditAssigneeId(task.assignee_id || "");
    setEditDueDate(task.due_date || "");
    setEditSubtasks(Array.isArray(task.subtasks) ? task.subtasks : []);
    setEditSubtaskInput("");
  }, []);

  // Handle ?taskId= query parameter gracefully (ignore stale/deleted task IDs)
  useEffect(() => {
    if (loading || !requestedTaskId) return;
    if (handledTaskParamRef.current === requestedTaskId) return;
    handledTaskParamRef.current = requestedTaskId;
    const match = tasks.find((t) => t.id === requestedTaskId);
    if (match) {
      void Promise.resolve().then(() => {
        openTaskModal(match);
      });
    }
  }, [loading, requestedTaskId, tasks, openTaskModal]);

  // Filtered tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      const matchAssignee =
        assigneeFilter === "All" ||
        t.assignee_id === assigneeFilter ||
        t.assignee_name === assigneeFilter;
      const matchPriority =
        priorityFilter === "All" || t.priority === priorityFilter;
      return matchAssignee && matchPriority;
    });
  }, [tasks, assigneeFilter, priorityFilter]);

  const assigneeOptions = useMemo(() => {
    return members.map((m) => ({
      id: m.id,
      label: m.display_name?.trim() || m.email.split("@")[0],
      email: m.email,
    }));
  }, [members]);

  // Create task handler
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || creating) return;

    setCreating(true);
    setErrorMsg(null);

    try {
      const selectedMember = members.find((m) => m.id === newAssigneeId);
      const res = await fetch("/api/organization/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: newDescription.trim(),
          status: newStatus,
          priority: newPriority,
          assignee_id: newAssigneeId || null,
          assignee_name: selectedMember
            ? selectedMember.display_name || selectedMember.email.split("@")[0]
            : null,
          due_date: newDueDate.trim() || null,
          subtasks: newSubtasks,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.task) {
        if (json?.tableMissing) setTableMissing(true);
        setErrorMsg(json?.error || "Failed to create task.");
        return;
      }

      const created = json.task as OrganizationTask;
      setTasks((prev) => [...prev, created]);
      setAddModalOpen(false);
      setNewTitle("");
      setNewDescription("");
      setNewPriority("Medium");
      setNewAssigneeId("");
      setNewDueDate("");
      setNewSubtasks([]);
      setNewSubtaskInput("");
      setToastMsg(`Created ${created.ticket_code || "task"}`);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error creating task."
      );
    } finally {
      setCreating(false);
    }
  };

  // Save edited task
  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || !editTitle.trim() || savingEdit) return;

    setSavingEdit(true);
    setErrorMsg(null);

    try {
      const selectedMember = members.find((m) => m.id === editAssigneeId);
      const res = await fetch(`/api/organization/tasks/${activeTask.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDescription.trim(),
          status: editStatus,
          priority: editPriority,
          assignee_id: editAssigneeId || null,
          assignee_name: selectedMember
            ? selectedMember.display_name || selectedMember.email.split("@")[0]
            : null,
          due_date: editDueDate.trim() || null,
          subtasks: editSubtasks,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.task) {
        setErrorMsg(json?.error || "Failed to save task changes.");
        return;
      }

      const updated = json.task as OrganizationTask;
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setActiveTask(null);
      setToastMsg(`Updated ${updated.ticket_code || "task"}`);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error saving task."
      );
    } finally {
      setSavingEdit(false);
    }
  };

  // Toggle subtask directly in edit modal and persist immediately if desired
  const handleToggleEditSubtask = (subtaskId: string) => {
    setEditSubtasks((prev) =>
      prev.map((st) =>
        st.id === subtaskId ? { ...st, completed: !st.completed } : st
      )
    );
  };

  const handleDeleteTask = async () => {
    if (!activeTask || deletingTask) return;
    setDeletingTask(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/organization/tasks/${activeTask.id}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to delete task.");
        return;
      }

      setTasks((prev) => prev.filter((t) => t.id !== activeTask.id));
      setToastMsg(`Deleted ${activeTask.ticket_code || "task"}`);
      setActiveTask(null);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "Network error deleting task."
      );
    } finally {
      setDeletingTask(false);
    }
  };

  // Drag & Drop handlers
  const resetDragState = () => {
    isDraggingRef.current = false;
    setDraggedTaskId(null);
    setDropTarget(null);
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 0);
  };

  const handleCardDragStart = (
    e: React.DragEvent<HTMLDivElement>,
    taskId: string
  ) => {
    isDraggingRef.current = true;
    justDraggedRef.current = true;
    setDraggedTaskId(taskId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", taskId);
  };

  const handleColumnDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    status: OrgTaskStatus
  ) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropTarget((prev) =>
      prev && prev.status === status && !prev.taskId ? prev : { status }
    );
  };

  const handleCardDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    status: OrgTaskStatus,
    targetTaskId: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";

    if (draggedTaskId === targetTaskId) {
      setDropTarget((prev) =>
        prev && prev.status === status && !prev.taskId ? prev : { status }
      );
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const position: "before" | "after" =
      e.clientY < rect.top + rect.height / 2 ? "before" : "after";

    setDropTarget((prev) => {
      if (
        prev &&
        prev.status === status &&
        prev.taskId === targetTaskId &&
        prev.position === position
      ) {
        return prev;
      }
      return { status, taskId: targetTaskId, position };
    });
  };

  const handleColumnDragLeave = (
    e: React.DragEvent<HTMLDivElement>,
    status: OrgTaskStatus
  ) => {
    if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
      return;
    }
    setDropTarget((prev) => (prev?.status === status ? null : prev));
  };

  const handleDropOnBoard = async (
    e: React.DragEvent<HTMLDivElement>,
    targetStatus: OrgTaskStatus,
    explicitTargetTaskId?: string
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const activeDraggedId =
      draggedTaskId || e.dataTransfer.getData("text/plain");
    if (!activeDraggedId) {
      resetDragState();
      return;
    }

    const targetTaskId =
      explicitTargetTaskId ??
      (dropTarget?.status === targetStatus ? dropTarget.taskId : undefined);
    const position =
      dropTarget?.status === targetStatus &&
      dropTarget.taskId === targetTaskId
        ? dropTarget.position || "before"
        : "before";

    const previousTasks = tasks;
    const sourceTask = previousTasks.find((t) => t.id === activeDraggedId);
    if (!sourceTask) {
      resetDragState();
      return;
    }

    const statusChanged = sourceTask.status !== targetStatus;

    // Build reordered tasks list
    const withoutDragged = previousTasks.filter(
      (t) => t.id !== activeDraggedId
    );
    const updatedTask: OrganizationTask = { ...sourceTask, status: targetStatus };

    let nextTasks: OrganizationTask[];
    if (targetTaskId && targetTaskId !== activeDraggedId) {
      const targetIndex = withoutDragged.findIndex(
        (t) => t.id === targetTaskId
      );
      if (targetIndex !== -1) {
        const insertIndex =
          position === "after" ? targetIndex + 1 : targetIndex;
        nextTasks = [...withoutDragged];
        nextTasks.splice(insertIndex, 0, updatedTask);
      } else {
        nextTasks = [...withoutDragged, updatedTask];
      }
    } else {
      let lastColIndex = -1;
      for (let i = withoutDragged.length - 1; i >= 0; i--) {
        if (withoutDragged[i].status === targetStatus) {
          lastColIndex = i;
          break;
        }
      }
      nextTasks = [...withoutDragged];
      if (lastColIndex !== -1) {
        nextTasks.splice(lastColIndex + 1, 0, updatedTask);
      } else {
        nextTasks.push(updatedTask);
      }
    }

    // Recompute sequential positions for tasks in targetStatus
    const targetColTasks = nextTasks.filter((t) => t.status === targetStatus);
    const positionById = new Map<string, number>();
    targetColTasks.forEach((t, idx) => positionById.set(t.id, idx));

    const normalizedNext = nextTasks.map((t) =>
      positionById.has(t.id) ? { ...t, position: positionById.get(t.id)! } : t
    );

    const newPosition = positionById.get(activeDraggedId) ?? 0;

    // Optimistic UI update
    setTasks(normalizedNext);
    if (activeTask && activeTask.id === activeDraggedId) {
      setActiveTask((prev) =>
        prev ? { ...prev, status: targetStatus, position: newPosition } : null
      );
    }

    if (statusChanged) {
      const label =
        COLUMNS.find((c) => c.id === targetStatus)?.label || targetStatus;
      setToastMsg(`Moved ${sourceTask.ticket_code || "task"} to ${label}`);
    }

    resetDragState();

    // Persist move & positions to backend
    try {
      const affectedIds = targetColTasks.filter(
        (t) =>
          t.id === activeDraggedId ||
          previousTasks.find((p) => p.id === t.id)?.position !== positionById.get(t.id)
      );

      const results = await Promise.all(
        affectedIds.map((t) =>
          fetch(`/api/organization/tasks/${t.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(t.id === activeDraggedId ? { status: targetStatus } : {}),
              position: positionById.get(t.id) ?? 0,
            }),
          })
        )
      );

      if (results.some((r) => !r.ok)) {
        setErrorMsg("Failed to persist task order to database. Refreshing...");
        void loadTasks(true);
      }
    } catch {
      setTasks(previousTasks);
      setErrorMsg("Network error updating task position.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Toast notification */}
      {toastMsg && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-[#243354] text-[#F8FAFC] dark:bg-[#D9B68F] dark:text-[#0F172A] border border-[#D9B68F]/60 shadow-xl text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#D9B68F] dark:text-[#243354]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Board Header & Controls */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-extrabold text-[var(--text-primary)] tracking-tight">
              Tasks &amp; Sprint Board
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/60 dark:bg-[#243354] dark:text-[#D9B68F] dark:border-[#334155]">
              {filteredTasks.length} {filteredTasks.length === 1 ? "Task" : "Tasks"}
            </span>
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] mt-1">
            Drag and drop task cards across columns or click any card to view and edit details.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Assignee Filter */}
          <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]">
            <User className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1]" />
            <select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none cursor-pointer"
              aria-label="Filter by Assignee"
            >
              <option value="All" className="bg-[var(--bg-surface)]">
                All Assignees
              </option>
              {assigneeOptions.map((m) => (
                <option key={m.id} value={m.id} className="bg-[var(--bg-surface)]">
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {/* Priority Filter */}
          <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1]" />
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-[var(--text-primary)] focus:outline-none cursor-pointer"
              aria-label="Filter by Priority"
            >
              <option value="All" className="bg-[var(--bg-surface)]">
                All Priorities
              </option>
              <option value="High" className="bg-[var(--bg-surface)]">
                High
              </option>
              <option value="Medium" className="bg-[var(--bg-surface)]">
                Medium
              </option>
              <option value="Low" className="bg-[var(--bg-surface)]">
                Low
              </option>
            </select>
          </div>

          {/* Refresh */}
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setErrorMsg(null);
              void loadTasks();
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#D9B68F] transition-colors cursor-pointer disabled:opacity-60"
            title="Refresh tasks"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {/* + Add Task */}
          <button
            type="button"
            onClick={() => {
              setNewStatus("todo");
              setAddModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Task
          </button>
        </div>
      </div>

      {/* Setup / Error Banner */}
      {(errorMsg || tableMissing) && (
        <div className="p-4 rounded-2xl border bg-amber-50 border-amber-200 text-amber-950 dark:bg-amber-950/40 dark:border-amber-800/70 dark:text-amber-200 flex items-start gap-3 text-xs sm:text-sm">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-bold">
              {tableMissing
                ? "Kanban Database Migration Required"
                : "Notice"}
            </p>
            <p className="text-xs opacity-90">{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 5-Column Kanban Board */}
      {loading && tasks.length === 0 ? (
        <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] py-20 flex flex-col items-center justify-center text-[#64748B] dark:text-[#CBD5E1]">
          <Loader2 className="w-8 h-8 animate-spin text-[#243354] dark:text-[#D9B68F] mb-3" />
          <p className="text-xs font-medium">Loading organization tasks...</p>
        </div>
      ) : (
        <div className="overflow-x-auto pb-4">
          <div className="flex gap-4 min-w-[1120px] items-start">
            {COLUMNS.map((col) => {
              const colTasks = filteredTasks.filter((t) => t.status === col.id);
              const isColumnDropActive =
                draggedTaskId !== null && dropTarget?.status === col.id;

              return (
                <div
                  key={col.id}
                  onDragOver={(e) => handleColumnDragOver(e, col.id)}
                  onDragLeave={(e) => handleColumnDragLeave(e, col.id)}
                  onDrop={(e) => void handleDropOnBoard(e, col.id)}
                  className={`w-72 flex-shrink-0 flex flex-col rounded-2xl p-3 shadow-2xs transition-colors min-h-[260px] ${
                    isColumnDropActive
                      ? "bg-[#F5EBE0]/80 border-2 border-dashed border-[#D9B68F] ring-2 ring-[#243354]/10 dark:bg-[#243354]/70 dark:border-[#D9B68F] dark:ring-[#D9B68F]/20"
                      : "bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                  }`}
                >
                  {/* Column Header */}
                  <div className="flex items-center justify-between pb-3 px-1 border-b border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        {col.label}
                      </span>
                      <span className="w-5 h-5 rounded-full bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] text-[10px] font-bold flex items-center justify-center">
                        {colTasks.length}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setNewStatus(col.id);
                        setAddModalOpen(true);
                      }}
                      className="p-1 rounded-md text-[#64748B] hover:text-[#243354] hover:bg-[var(--bg-canvas)] dark:text-[#CBD5E1] dark:hover:text-[#D9B68F] transition-colors cursor-pointer"
                      title={`Add task to ${col.label}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Cards Stack */}
                  <div className="flex-1 pt-3 flex flex-col gap-3 min-h-[160px]">
                    {colTasks.length === 0 ? (
                      <div
                        className={`py-10 px-4 text-center text-xs rounded-xl border-2 border-dashed flex flex-col items-center justify-center gap-1 transition-colors ${
                          isColumnDropActive
                            ? "border-[#243354]/60 bg-[#D9B68F]/20 text-[#243354] dark:border-[#D9B68F] dark:text-[#D9B68F] font-semibold"
                            : "border-[var(--border-subtle)] text-[#94A3B8] dark:text-slate-400"
                        }`}
                      >
                        <span>
                          {isColumnDropActive
                            ? `Drop card into ${col.label}`
                            : `No tasks in ${col.label}`}
                        </span>
                        {!isColumnDropActive && (
                          <span className="text-[11px] opacity-80">
                            Drag a task card here
                          </span>
                        )}
                      </div>
                    ) : (
                      colTasks.map((task) => {
                        const isDragged = draggedTaskId === task.id;
                        const isDropBefore =
                          draggedTaskId !== null &&
                          draggedTaskId !== task.id &&
                          dropTarget?.status === col.id &&
                          dropTarget?.taskId === task.id &&
                          dropTarget?.position === "before";
                        const isDropAfter =
                          draggedTaskId !== null &&
                          draggedTaskId !== task.id &&
                          dropTarget?.status === col.id &&
                          dropTarget?.taskId === task.id &&
                          dropTarget?.position === "after";
                        const subtasksList = Array.isArray(task.subtasks)
                          ? task.subtasks
                          : [];

                        return (
                          <div key={task.id} className="relative flex flex-col">
                            {isDropBefore && (
                              <div className="h-1 rounded-full bg-[#D9B68F] border border-[#243354]/40 mb-2" />
                            )}
                            <div
                              draggable
                              onDragStart={(e) =>
                                handleCardDragStart(e, task.id)
                              }
                              onDragOver={(e) =>
                                handleCardDragOver(e, col.id, task.id)
                              }
                              onDrop={(e) =>
                                void handleDropOnBoard(e, col.id, task.id)
                              }
                              onDragEnd={resetDragState}
                              onClick={() => {
                                if (
                                  isDraggingRef.current ||
                                  justDraggedRef.current
                                ) {
                                  return;
                                }
                                openTaskModal(task);
                              }}
                              className={`group p-3.5 bg-[var(--bg-canvas)] rounded-xl border transition-all flex flex-col gap-2.5 cursor-grab active:cursor-grabbing ${
                                isDragged
                                  ? "opacity-50 border-[#D9B68F] shadow-lg ring-2 ring-[#D9B68F]/50"
                                  : "border-[var(--border-subtle)] hover:border-[#D9B68F] hover:shadow-md"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-mono font-bold text-[#64748B] dark:text-[#CBD5E1]">
                                  {task.ticket_code || "TASK"}
                                </span>
                                <PriorityBadge priority={task.priority} />
                              </div>

                              <h3 className="text-xs font-bold text-[var(--text-primary)] leading-snug line-clamp-2">
                                {task.title}
                              </h3>

                              {subtasksList.length > 0 && (
                                <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#64748B] dark:text-[#CBD5E1]">
                                  <CheckSquare className="w-3 h-3 text-[#D9B68F]" />
                                  <span>
                                    {subtasksList.filter((s) => s.completed).length}/
                                    {subtasksList.length} subtasks
                                  </span>
                                </div>
                              )}

                              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                                <div className="inline-flex items-center gap-1.5 min-w-0">
                                  <div className="w-5 h-5 rounded-full bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] flex items-center justify-center text-[10px] font-bold flex-shrink-0">
                                    {getInitials(task.assignee_name)}
                                  </div>
                                  <span className="text-xs font-medium text-[var(--text-primary)] truncate max-w-[110px]">
                                    {task.assignee_name || "Unassigned"}
                                  </span>
                                </div>

                                {task.due_date && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] dark:text-[#CBD5E1] flex-shrink-0">
                                    <Calendar className="w-3 h-3" />
                                    {task.due_date}
                                  </span>
                                )}
                              </div>
                            </div>
                            {isDropAfter && (
                              <div className="h-1 rounded-full bg-[#D9B68F] border border-[#243354]/40 mt-2" />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* + Add Task Modal */}
      {addModalOpen && (
        <div
          onClick={() => setAddModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Create new task"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#D9B68F]" />
                Add New Task
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="p-1 rounded-md text-[#CBD5E1] hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateTask}
              className="p-6 overflow-y-auto flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Title *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Implement SSO login callback"
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Scope, acceptance criteria, or notes..."
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F] resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Column Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) =>
                      setNewStatus(e.target.value as OrgTaskStatus)
                    }
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  >
                    {COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Priority
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) =>
                      setNewPriority(e.target.value as OrgTaskPriority)
                    }
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Assignee
                  </label>
                  <select
                    value={newAssigneeId}
                    onChange={(e) => setNewAssigneeId(e.target.value)}
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  >
                    <option value="">Unassigned</option>
                    {assigneeOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  />
                </div>
              </div>

              {/* Subtasks builder */}
              <div className="flex flex-col gap-2">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Subtasks
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSubtaskInput}
                    onChange={(e) => setNewSubtaskInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const text = newSubtaskInput.trim();
                        if (!text) return;
                        setNewSubtasks((prev) => [
                          ...prev,
                          {
                            id: `sub-${Date.now()}`,
                            title: text,
                            completed: false,
                          },
                        ]);
                        setNewSubtaskInput("");
                      }
                    }}
                    placeholder="Add a subtask and click +..."
                    className="flex-1 px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const text = newSubtaskInput.trim();
                      if (!text) return;
                      setNewSubtasks((prev) => [
                        ...prev,
                        {
                          id: `sub-${Date.now()}`,
                          title: text,
                          completed: false,
                        },
                      ]);
                      setNewSubtaskInput("");
                    }}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#D9B68F] text-xs font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>
                {newSubtasks.length > 0 && (
                  <div className="space-y-1">
                    {newSubtasks.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs"
                      >
                        <span className="truncate">{st.title}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setNewSubtasks((prev) =>
                              prev.filter((item) => item.id !== st.id)
                            )
                          }
                          className="text-slate-400 hover:text-red-500 cursor-pointer"
                          aria-label="Remove subtask"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1] hover:bg-[var(--bg-canvas)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newTitle.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{creating ? "Creating..." : "Create Task"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Task Detail Edit / Delete Modal */}
      {activeTask && (
        <div
          onClick={() => setActiveTask(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Task details"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[var(--bg-surface)] rounded-2xl shadow-2xl border border-[var(--border-subtle)] overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#1B2742] text-[#D9B68F] border border-[#334155]">
                  {activeTask.ticket_code || "TASK"}
                </span>
                <span className="text-xs text-[#CBD5E1]">Task Details</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTask(null)}
                className="p-1.5 rounded-lg text-[#CBD5E1] hover:text-white hover:bg-[#1B2742] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveTask}
              className="p-6 overflow-y-auto flex flex-col gap-4"
            >
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Title *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="px-3 py-2 rounded-xl text-sm font-semibold bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(e.target.value as OrgTaskStatus)
                    }
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  >
                    {COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Priority
                  </label>
                  <select
                    value={editPriority}
                    onChange={(e) =>
                      setEditPriority(e.target.value as OrgTaskPriority)
                    }
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Assignee
                  </label>
                  <select
                    value={editAssigneeId}
                    onChange={(e) => setEditAssigneeId(e.target.value)}
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  >
                    <option value="">Unassigned</option>
                    {assigneeOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="px-3 py-2 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F] resize-none"
                />
              </div>

              {/* Subtasks Checklist */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Subtasks ({editSubtasks.filter((s) => s.completed).length}/
                    {editSubtasks.length})
                  </span>
                </div>

                {editSubtasks.length > 0 && (
                  <div className="w-full h-1.5 bg-[var(--border-subtle)] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#D9B68F] transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (editSubtasks.filter((s) => s.completed).length /
                            editSubtasks.length) *
                            100
                        )}%`,
                      }}
                    />
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  {editSubtasks.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                    >
                      <label className="flex items-center gap-2.5 flex-1 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={st.completed}
                          onChange={() => handleToggleEditSubtask(st.id)}
                          className="w-4 h-4 rounded accent-[#243354] dark:accent-[#D9B68F] cursor-pointer"
                        />
                        <span
                          className={`text-xs truncate ${
                            st.completed
                              ? "line-through text-[#94A3B8]"
                              : "text-[var(--text-primary)] font-medium"
                          }`}
                        >
                          {st.title}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setEditSubtasks((prev) =>
                            prev.filter((item) => item.id !== st.id)
                          )
                        }
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                        aria-label="Remove subtask"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={editSubtaskInput}
                    onChange={(e) => setEditSubtaskInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const text = editSubtaskInput.trim();
                        if (!text) return;
                        setEditSubtasks((prev) => [
                          ...prev,
                          {
                            id: `sub-${Date.now()}`,
                            title: text,
                            completed: false,
                          },
                        ]);
                        setEditSubtaskInput("");
                      }
                    }}
                    placeholder="Add subtask..."
                    className="flex-1 px-3 py-1.5 rounded-xl text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[#D9B68F]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const text = editSubtaskInput.trim();
                      if (!text) return;
                      setEditSubtasks((prev) => [
                        ...prev,
                        {
                          id: `sub-${Date.now()}`,
                          title: text,
                          completed: false,
                        },
                      ]);
                      setEditSubtaskInput("");
                    }}
                    className="px-3 py-1.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[#D9B68F] text-xs font-bold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => void handleDeleteTask()}
                  disabled={deletingTask}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/60 cursor-pointer disabled:opacity-50"
                >
                  {deletingTask ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Delete</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTask(null)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1] hover:bg-[var(--bg-canvas)] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit || !editTitle.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs disabled:opacity-60 cursor-pointer"
                  >
                    {savingEdit && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>{savingEdit ? "Saving..." : "Save Changes"}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OrganizationTasksPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
          Loading organization tasks...
        </div>
      }
    >
      <OrganizationTasksContent />
    </Suspense>
  );
}
