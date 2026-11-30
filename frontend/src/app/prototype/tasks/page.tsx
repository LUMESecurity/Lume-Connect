"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Search,
  Bell,
  Calendar,
  CheckSquare,
  FolderOpen,
  MessageSquare,
  Video,
  Settings,
  Plus,
  X,
  User,
  Users,
  FileText,
  Send,
  LayoutGrid,
  CheckCircle2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";

/* =========================================================================
   Types & Data Definitions
   Strict TravLume Palette:
   - Primary / Slate Blue: #243354
   - Accent / Sand / Tan: #D9B68F
   - Background Canvas: #F8FAFC
   - Soft Fills: #F5EBE0, #F1F5F9, #E2E8F0, #0F172A
   ========================================================================= */

export type TaskStatus =
  | "not_started"
  | "to_do"
  | "in_progress"
  | "in_review"
  | "completed";

export type TaskPriority = "High" | "Medium" | "Low";

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface Comment {
  id: string;
  author: string;
  avatar: string;
  timestamp: string;
  text: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: {
    name: string;
    avatar: string;
    role: string;
  };
  dueDate: string;
  subtasks: Subtask[];
  comments: Comment[];
}

export interface NotificationItem {
  id: string;
  type: "mention" | "message" | "meeting" | "assignment";
  title: string;
  description: string;
  timestamp: string;
  sender: string;
  unread: boolean;
  meetingDetails?: {
    platform: string;
    roomName: string;
    scheduledTime: string;
  };
}

export interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  category: "Messages" | "Employees" | "Teams/Channels" | "Files" | "Tasks" | "Meetings";
  badge?: string;
  taskId?: string;
}

/* =========================================================================
   Initial Mock Data
   10 Realistic TravLume Tasks: LUME-101 to LUME-110
   ========================================================================= */

const INITIAL_TASKS: Task[] = [
  {
    id: "LUME-101",
    title: "Supabase Schema Migration & RLS Security Policies",
    description:
      "Define PostgreSQL tables for organization members, presence tracking, and enforce strict row-level security for auth.uid().",
    status: "completed",
    priority: "High",
    assignee: {
      name: "Kavana TS",
      avatar: "KT",
      role: "Security Engineer",
    },
    dueDate: "Nov 28, 2026",
    subtasks: [
      { id: "s1", title: "Create public.organization_members schema", completed: true },
      { id: "s2", title: "Configure RLS policies for auth.uid()", completed: true },
      { id: "s3", title: "Add automated updated_at SQL triggers", completed: true },
    ],
    comments: [
      {
        id: "c1",
        author: "Kavana TS",
        avatar: "KT",
        timestamp: "Nov 28, 4:15 PM",
        text: "Migration verified against local Supabase instance. All 7 RLS test suites passing.",
      },
    ],
  },
  {
    id: "LUME-102",
    title: "TravLume Brand Tokens & Shared Workspace Shell",
    description:
      "Integrate Slate Blue (#243354) and Sand/Tan (#D9B68F) color palettes across the top navbar, workspace sidebar, and typography.",
    status: "completed",
    priority: "Medium",
    assignee: {
      name: "Arya Kanduri",
      avatar: "AK",
      role: "UI/UX Lead",
    },
    dueDate: "Nov 29, 2026",
    subtasks: [
      { id: "s1", title: "Export SVG icons with 2-color brand stroke", completed: true },
      { id: "s2", title: "Build responsive WorkspaceSidebar component", completed: true },
      { id: "s3", title: "Configure dark/light theme token fallbacks", completed: true },
    ],
    comments: [
      {
        id: "c1",
        author: "Arya Kanduri",
        avatar: "AK",
        timestamp: "Nov 29, 2:30 PM",
        text: "Brand tokens verified in Figma tokens studio and matching exact 1440x900 viewport specs.",
      },
    ],
  },
  {
    id: "LUME-103",
    title: "Realtime Presence Heartbeat & Status Engine",
    description:
      "Implement client-side presence broadcast over Supabase channels with 30-second heartbeat and automated offline disconnect detection.",
    status: "in_review",
    priority: "High",
    assignee: {
      name: "Gagan A",
      avatar: "GA",
      role: "Full-Stack Engineer",
    },
    dueDate: "Nov 30, 2026",
    subtasks: [
      { id: "s1", title: "Setup Supabase presence channel listeners", completed: true },
      { id: "s2", title: "Implement heartbeat interval with cleanup on unmount", completed: true },
      { id: "s3", title: "Render PresenceBadge dot and pill indicators", completed: false },
    ],
    comments: [
      {
        id: "c1",
        author: "Gagan A",
        avatar: "GA",
        timestamp: "Nov 30, 5:40 PM",
        text: "Heartbeat engine is ready for PR review. Handles tab hidden visibility changes seamlessly.",
      },
    ],
  },
  {
    id: "LUME-104",
    title: "Ticket 1.1.4 — Kanban Board Prototype & Figma Export",
    description:
      "Build high-fidelity 5-column Kanban board, task detail modal, notifications drawer, and global search command palette with Figma export helper mode.",
    status: "in_progress",
    priority: "High",
    assignee: {
      name: "Gagan A",
      avatar: "GA",
      role: "Full-Stack Engineer",
    },
    dueDate: "Dec 02, 2026",
    subtasks: [
      { id: "s1", title: "5-column Kanban layout with priority badges", completed: true },
      { id: "s2", title: "Task detail modal with interactive subtask checklist", completed: true },
      { id: "s3", title: "Slide-over notifications drawer with Jitsi invite", completed: true },
      { id: "s4", title: "Global search command palette with 6 grouped categories", completed: true },
      { id: "s5", title: "Figma export layout stacking 4 distinct 1440x900 frames", completed: true },
    ],
    comments: [
      {
        id: "c1",
        author: "gk Mahalakshmi",
        avatar: "GM",
        timestamp: "Today, 10:15 AM",
        text: "Make sure all 4 states can be imported directly into Figma using html.to.design plugin in one click.",
      },
      {
        id: "c2",
        author: "Gagan A",
        avatar: "GA",
        timestamp: "Today, 11:30 AM",
        text: "Added dedicated 'Figma Export Layout' toggle that renders all 4 frames at exact 1440x900 dimensions.",
      },
    ],
  },
  {
    id: "LUME-105",
    title: "Employee Profile & Organization Management Backend",
    description:
      "Implement authenticated endpoints for member role upgrades, presence status overrides, and avatar uploads to Supabase storage.",
    status: "in_review",
    priority: "High",
    assignee: {
      name: "Kavana TS",
      avatar: "KT",
      role: "Security Engineer",
    },
    dueDate: "Dec 01, 2026",
    subtasks: [
      { id: "s1", title: "Create PATCH /api/organization/profile endpoint", completed: true },
      { id: "s2", title: "Enforce last active org_admin protection logic", completed: true },
      { id: "s3", title: "Add real-time session invalidation on member deactivation", completed: false },
    ],
    comments: [
      {
        id: "c1",
        author: "Kavana TS",
        avatar: "KT",
        timestamp: "Yesterday, 3:20 PM",
        text: "Last admin protection guard blocks any demotion if count <= 1.",
      },
    ],
  },
  {
    id: "LUME-106",
    title: "Jitsi Meet In-App Video Conferencing Dock",
    description:
      "Embed 8x8 Jitsi Meet container into workspace meeting tab with picture-in-picture floating mini-dock when navigating chat or tasks.",
    status: "in_progress",
    priority: "Medium",
    assignee: {
      name: "Arya Kanduri",
      avatar: "AK",
      role: "UI/UX Lead",
    },
    dueDate: "Dec 03, 2026",
    subtasks: [
      { id: "s1", title: "Load external Jitsi Meet API script", completed: true },
      { id: "s2", title: "Design responsive video grid container", completed: true },
      { id: "s3", title: "Implement draggable floating meeting pill", completed: false },
    ],
    comments: [
      {
        id: "c1",
        author: "Arya Kanduri",
        avatar: "AK",
        timestamp: "Today, 9:00 AM",
        text: "Testing Jitsi iframe sandbox permissions for camera and microphone access.",
      },
    ],
  },
  {
    id: "LUME-107",
    title: "Shared Team Files & Asset Storage Bucket",
    description:
      "Setup Supabase storage bucket `org-assets` with 5MB upload limits and virus scanning stub for team attachments.",
    status: "to_do",
    priority: "Medium",
    assignee: {
      name: "gk Mahalakshmi",
      avatar: "GM",
      role: "Product Operations",
    },
    dueDate: "Dec 05, 2026",
    subtasks: [
      { id: "s1", title: "Configure allowed MIME types for PNG, JPEG, WebP, PDF", completed: false },
      { id: "s2", title: "Build drag-and-drop file upload zone", completed: false },
      { id: "s3", title: "Implement file preview modal and download links", completed: false },
    ],
    comments: [],
  },
  {
    id: "LUME-108",
    title: "End-to-End Chat Encryption & Message History",
    description:
      "Client-side key exchange and message payload encryption for 1:1 direct messages and private team channels.",
    status: "to_do",
    priority: "High",
    assignee: {
      name: "Kavana TS",
      avatar: "KT",
      role: "Security Engineer",
    },
    dueDate: "Dec 06, 2026",
    subtasks: [
      { id: "s1", title: "WebCrypto AES-GCM 256-bit key pair generation", completed: false },
      { id: "s2", title: "Message payload envelope encryption", completed: false },
      { id: "s3", title: "IndexedDB client cache for local decryption keys", completed: false },
    ],
    comments: [],
  },
  {
    id: "LUME-109",
    title: "Calendar Sprint Events & Google Cal Sync",
    description:
      "Sync sprint deadlines, team meetings, and scheduled code reviews into unified workspace calendar view.",
    status: "not_started",
    priority: "Low",
    assignee: {
      name: "gk Mahalakshmi",
      avatar: "GM",
      role: "Product Operations",
    },
    dueDate: "Dec 08, 2026",
    subtasks: [
      { id: "s1", title: "Sprint event timeline visualizer component", completed: false },
      { id: "s2", title: "iCal / Google Calendar subscribe feed URL", completed: false },
    ],
    comments: [],
  },
  {
    id: "LUME-110",
    title: "Mobile React Native Native Push Notifications",
    description:
      "Integrate Expo push tokens with Supabase webhook edge functions for background message alerts.",
    status: "not_started",
    priority: "Low",
    assignee: {
      name: "Gagan A",
      avatar: "GA",
      role: "Full-Stack Engineer",
    },
    dueDate: "Dec 10, 2026",
    subtasks: [
      { id: "s1", title: "Register Expo push token on mobile auth", completed: false },
      { id: "s2", title: "Configure APNs & FCM certificates", completed: false },
    ],
    comments: [],
  },
];

const INITIAL_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "notif-1",
    type: "mention",
    title: "Arya Kanduri mentioned you in #design-sync",
    description:
      '"@Gagan A could you check the 1440x900 viewport spacing on the Figma export mode frames?"',
    timestamp: "12m ago",
    sender: "Arya Kanduri",
    unread: true,
  },
  {
    id: "notif-2",
    type: "message",
    title: "New direct message from Kavana TS",
    description:
      '"Checked the Supabase RLS security policies, all 7 API test suites passed without errors!"',
    timestamp: "34m ago",
    sender: "Kavana TS",
    unread: true,
  },
  {
    id: "notif-3",
    type: "meeting",
    title: "Jitsi Meeting Invite: Sprint 1 Prototype Review",
    description:
      "Interactive walk-through of the Kanban board, notifications drawer, and Figma export features.",
    timestamp: "Today at 4:30 PM (Starts in 15m)",
    sender: "Arya Kanduri",
    unread: true,
    meetingDetails: {
      platform: "Jitsi Meet",
      roomName: "travlume-sprint1-review",
      scheduledTime: "4:30 PM - 5:15 PM",
    },
  },
  {
    id: "notif-4",
    type: "assignment",
    title: "gk Mahalakshmi assigned you to Ticket 1.1.4 — Kanban Board",
    description:
      "Assigned high-priority ticket LUME-104: Kanban Board Prototype & Figma Export to you.",
    timestamp: "1h ago",
    sender: "gk Mahalakshmi",
    unread: true,
  },
];

const SEARCH_RESULTS: SearchResultItem[] = [
  {
    id: "m-1",
    category: "Messages",
    title: "Arya Kanduri in #design-sync",
    subtitle: "Updated the #design-sync prototype specs for sprint 1 board view",
    badge: "12m ago",
  },
  {
    id: "m-2",
    category: "Messages",
    title: "Kavana TS in #engineering-core",
    subtitle: "Supabase RLS policies are locked down for org_admin and members",
    badge: "34m ago",
  },
  {
    id: "e-1",
    category: "Employees",
    title: "Gagan A",
    subtitle: "Full-Stack Engineer • Available",
    badge: "Online",
  },
  {
    id: "e-2",
    category: "Employees",
    title: "Arya Kanduri",
    subtitle: "UI/UX Design Lead • In Meeting",
    badge: "In Meeting",
  },
  {
    id: "e-3",
    category: "Employees",
    title: "Kavana TS",
    subtitle: "Security Engineer • Available",
    badge: "Online",
  },
  {
    id: "e-4",
    category: "Employees",
    title: "gk Mahalakshmi",
    subtitle: "Product Operations • Busy",
    badge: "Busy",
  },
  {
    id: "c-1",
    category: "Teams/Channels",
    title: "#design-sync",
    subtitle: "UI/UX design reviews, tokens, and prototype asset coordination",
    badge: "8 members",
  },
  {
    id: "c-2",
    category: "Teams/Channels",
    title: "#engineering-core",
    subtitle: "Full-stack development, database architecture, and Supabase RLS",
    badge: "14 members",
  },
  {
    id: "c-3",
    category: "Teams/Channels",
    title: "#announcements",
    subtitle: "Organization-wide TravLume product milestones & releases",
    badge: "32 members",
  },
  {
    id: "f-1",
    category: "Files",
    title: "travlume-brand-guidelines-v2.pdf",
    subtitle: "2.4 MB • Uploaded by Arya Kanduri",
    badge: "PDF",
  },
  {
    id: "f-2",
    category: "Files",
    title: "sprint-1-architecture-spec.drawio",
    subtitle: "840 KB • Uploaded by Gagan A",
    badge: "Diagram",
  },
  {
    id: "f-3",
    category: "Files",
    title: "kanban-user-flow-wireframe.png",
    subtitle: "1.2 MB • Uploaded by Arya Kanduri",
    badge: "PNG",
  },
  {
    id: "t-1",
    category: "Tasks",
    title: "LUME-104: Ticket 1.1.4 — Kanban Board Prototype & Figma Export",
    subtitle: "In Progress • Assignee: Gagan A • High Priority",
    badge: "High",
    taskId: "LUME-104",
  },
  {
    id: "t-2",
    category: "Tasks",
    title: "LUME-101: Supabase Schema Migration & RLS Security Policies",
    subtitle: "Completed • Assignee: Kavana TS • High Priority",
    badge: "High",
    taskId: "LUME-101",
  },
  {
    id: "t-3",
    category: "Tasks",
    title: "LUME-103: Realtime Presence Heartbeat & Status Engine",
    subtitle: "In Review • Assignee: Gagan A • High Priority",
    badge: "High",
    taskId: "LUME-103",
  },
  {
    id: "t-4",
    category: "Tasks",
    title: "LUME-106: Jitsi Meet In-App Video Conferencing Dock",
    subtitle: "In Progress • Assignee: Arya Kanduri • Medium Priority",
    badge: "Medium",
    taskId: "LUME-106",
  },
  {
    id: "mt-1",
    category: "Meetings",
    title: "Sprint 1 Prototype Review",
    subtitle: "Today at 4:30 PM • Jitsi Meet • Room: travlume-sprint1-review",
    badge: "In 15m",
  },
  {
    id: "mt-2",
    category: "Meetings",
    title: "Weekly Engineering All-Hands",
    subtitle: "Friday at 10:00 AM • Jitsi Meet • Room: travlume-eng-allhands",
    badge: "Recurring",
  },
];

const COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: "not_started", label: "Not Started" },
  { id: "to_do", label: "To Do" },
  { id: "in_progress", label: "In Progress" },
  { id: "in_review", label: "In Review" },
  { id: "completed", label: "Completed" },
];

/* =========================================================================
   Component: TravLume Brand Logo
   ========================================================================= */

function BrandLogo() {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="w-8 h-8 rounded-lg bg-[#D9B68F] flex items-center justify-center text-[#243354] font-black text-sm tracking-tighter shadow-sm">
        TL
      </div>
      <div className="flex flex-col">
        <span className="text-sm font-bold tracking-tight text-white flex items-center gap-1.5">
          TravLume <span className="text-[#D9B68F] font-semibold text-xs">Connect</span>
        </span>
        <span className="text-[10px] uppercase font-mono tracking-widest text-[#D9B68F]/80">
          Sprint Workspace
        </span>
      </div>
    </div>
  );
}

/* =========================================================================
   Component: Priority Badge (Strict TravLume Palette)
   ========================================================================= */

function PriorityBadge({ priority }: { priority: TaskPriority }) {
  if (priority === "High") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#243354] text-[#F8FAFC] border border-[#243354]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#D9B68F]" />
        High
      </span>
    );
  }
  if (priority === "Medium") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/50">
        <span className="w-1.5 h-1.5 rounded-full bg-[#D9B68F]" />
        Medium
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F1F5F9] text-[#243354] border border-[#E2E8F0]">
      <span className="w-1.5 h-1.5 rounded-full bg-[#94A3B8]" />
      Low
    </span>
  );
}

/* =========================================================================
   Component: Assignee Badge
   ========================================================================= */

function AssigneeBadge({
  assignee,
  showName = true,
}: {
  assignee: { name: string; avatar: string };
  showName?: boolean;
}) {
  return (
    <div className="inline-flex items-center gap-1.5" title={assignee.name}>
      <div className="w-5 h-5 rounded-full bg-[#243354] text-[#D9B68F] border border-[#D9B68F]/40 flex items-center justify-center text-[10px] font-bold shadow-2xs">
        {assignee.avatar}
      </div>
      {showName && (
        <span className="text-xs font-medium text-[#243354] truncate max-w-[100px]">
          {assignee.name}
        </span>
      )}
    </div>
  );
}

/* =========================================================================
   Main Prototype Component: TasksPrototypePage
   ========================================================================= */

export default function TasksPrototypePage() {
  // Master Task State
  const [tasks, setTasks] = useState<Task[]>(INITIAL_TASKS);
  const [activeTask, setActiveTask] = useState<Task | null>(null);

  // Modals & Drawers State
  const [notificationsDrawerOpen, setNotificationsDrawerOpen] = useState(false);
  const [searchOverlayOpen, setSearchOverlayOpen] = useState(false);
  const [figmaExportMode, setFigmaExportMode] = useState(false);
  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);

  // Filters
  const [assigneeFilter, setAssigneeFilter] = useState<string>("All");
  const [priorityFilter, setPriorityFilter] = useState<string>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchCategoryFilter, setSearchCategoryFilter] = useState<string>("All");
  const [notificationTab, setNotificationTab] = useState<"All" | "Unread" | "Mentions">("All");

  // Notifications
  const [notifications, setNotifications] = useState<NotificationItem[]>(INITIAL_NOTIFICATIONS);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // New Comment Input
  const [newCommentText, setNewCommentText] = useState("");

  // New Task Input Form
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDescription, setNewTaskDescription] = useState("");
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>("Medium");
  const [newTaskStatus, setNewTaskStatus] = useState<TaskStatus>("to_do");
  const [newTaskAssignee, setNewTaskAssignee] = useState("Gagan A");

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Unread notifications count
  const unreadCount = useMemo(
    () => notifications.filter((n) => n.unread).length,
    [notifications]
  );

  // Auto-focus search input when opened
  useEffect(() => {
    if (searchOverlayOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [searchOverlayOpen]);

  // Global Keyboard listener for ⌘K and Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOverlayOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setSearchOverlayOpen(false);
        setNotificationsDrawerOpen(false);
        setActiveTask(null);
        setNewTaskModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Toast auto-clear
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Handle Mark all as read
  const handleMarkAllAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })));
    setToastMessage("All notifications marked as read.");
  };

  // Handle Toggle Subtask
  const handleToggleSubtask = (taskId: string, subtaskId: string) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const updatedSubtasks = t.subtasks.map((st) =>
          st.id === subtaskId ? { ...st, completed: !st.completed } : st
        );
        return { ...t, subtasks: updatedSubtasks };
      })
    );
    if (activeTask && activeTask.id === taskId) {
      setActiveTask((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          subtasks: prev.subtasks.map((st) =>
            st.id === subtaskId ? { ...st, completed: !st.completed } : st
          ),
        };
      });
    }
  };

  // Handle Status Change
  const handleUpdateTaskStatus = (taskId: string, newStatus: TaskStatus) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: newStatus } : t))
    );
    if (activeTask && activeTask.id === taskId) {
      setActiveTask((prev) => (prev ? { ...prev, status: newStatus } : null));
    }
    setToastMessage(`Task ${taskId} moved to ${newStatus.replace("_", " ")}`);
  };

  // Handle Add Comment
  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || !newCommentText.trim()) return;

    const newComment: Comment = {
      id: `c-${Date.now()}`,
      author: "Gagan A",
      avatar: "GA",
      timestamp: "Just now",
      text: newCommentText.trim(),
    };

    setTasks((prev) =>
      prev.map((t) =>
        t.id === activeTask.id
          ? { ...t, comments: [...t.comments, newComment] }
          : t
      )
    );

    setActiveTask((prev) =>
      prev ? { ...prev, comments: [...prev.comments, newComment] } : null
    );

    setNewCommentText("");
  };

  // Handle Create New Task
  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;

    const avatarMap: Record<string, string> = {
      "Gagan A": "GA",
      "Arya Kanduri": "AK",
      "Kavana TS": "KT",
      "gk Mahalakshmi": "GM",
    };

    const newTask: Task = {
      id: `LUME-${100 + tasks.length + 1}`,
      title: newTaskTitle.trim(),
      description: newTaskDescription.trim() || "No additional description provided.",
      status: newTaskStatus,
      priority: newTaskPriority,
      assignee: {
        name: newTaskAssignee,
        avatar: avatarMap[newTaskAssignee] || "TL",
        role: "Team Member",
      },
      dueDate: "Dec 12, 2026",
      subtasks: [
        { id: "s1", title: "Review requirements", completed: false },
        { id: "s2", title: "Implement changes", completed: false },
      ],
      comments: [],
    };

    setTasks((prev) => [newTask, ...prev]);
    setNewTaskTitle("");
    setNewTaskDescription("");
    setNewTaskModalOpen(false);
    setToastMessage(`Task ${newTask.id} successfully created.`);
  };

  // Handle Jitsi Join
  const handleJoinMeeting = (roomName: string) => {
    setToastMessage(`Launching Jitsi Meet room: ${roomName}...`);
  };

  // Handle Jitsi Decline
  const handleDeclineMeeting = (notifId: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notifId));
    setToastMessage("Meeting invite declined.");
  };

  // Filtered Tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      const matchAssignee =
        assigneeFilter === "All" || t.assignee.name === assigneeFilter;
      const matchPriority =
        priorityFilter === "All" || t.priority === priorityFilter;
      return matchAssignee && matchPriority;
    });
  }, [tasks, assigneeFilter, priorityFilter]);

  // Filtered Notifications
  const filteredNotifications = useMemo(() => {
    if (notificationTab === "Unread") {
      return notifications.filter((n) => n.unread);
    }
    if (notificationTab === "Mentions") {
      return notifications.filter((n) => n.type === "mention");
    }
    return notifications;
  }, [notifications, notificationTab]);

  // Filtered Search Results
  const filteredSearchResults = useMemo(() => {
    return SEARCH_RESULTS.filter((item) => {
      const matchCategory =
        searchCategoryFilter === "All" || item.category === searchCategoryFilter;
      const matchQuery =
        !searchQuery.trim() ||
        item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.subtitle.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCategory && matchQuery;
    });
  }, [searchCategoryFilter, searchQuery]);

  // Grouped Search Results
  const groupedSearchResults = useMemo(() => {
    const groups: Record<string, SearchResultItem[]> = {
      Messages: [],
      Employees: [],
      "Teams/Channels": [],
      Files: [],
      Tasks: [],
      Meetings: [],
    };

    filteredSearchResults.forEach((res) => {
      if (groups[res.category]) {
        groups[res.category].push(res);
      }
    });

    return groups;
  }, [filteredSearchResults]);

  /* =========================================================================
     Subcomponent: Workspace Shell Top Navigation Bar (Dark #243354)
     ========================================================================= */

  const renderTopNavbar = (
    options: {
      onBellClick?: () => void;
      onSearchClick?: () => void;
    } = {}
  ) => {
    return (
      <header className="h-16 bg-[#243354] border-b border-[#1B2742] px-6 flex items-center justify-between gap-4 select-none flex-shrink-0 z-20">
        {/* Brand Left */}
        <div className="flex items-center gap-4">
          <BrandLogo />
          <div className="hidden sm:flex items-center gap-2 pl-4 border-l border-[#334155]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#334155] text-[#D9B68F] border border-[#D9B68F]/30">
              <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
              Sprint 1 Active
            </span>
          </div>
        </div>

        {/* Search Trigger (⌘K) Center */}
        <div className="flex-1 max-w-md mx-auto">
          <button
            type="button"
            onClick={options.onSearchClick || (() => setSearchOverlayOpen(true))}
            className="w-full flex items-center justify-between gap-3 px-4 py-2 rounded-xl text-xs font-medium bg-[#1B2742] text-[#CBD5E1] border border-[#334155] hover:border-[#D9B68F] hover:text-white transition-all cursor-pointer shadow-inner"
            aria-label="Search messages, people, tasks, and files"
          >
            <span className="flex items-center gap-2.5 truncate">
              <Search className="w-3.5 h-3.5 text-[#D9B68F] flex-shrink-0" />
              <span>Search messages, people, tasks, and files...</span>
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-[#243354] border border-[#334155] text-[10px] font-mono font-bold text-[#D9B68F]">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Right Section: Bell + User Presence Avatar */}
        <div className="flex items-center gap-3">
          {/* Notification Bell */}
          <button
            type="button"
            onClick={options.onBellClick || (() => setNotificationsDrawerOpen((prev) => !prev))}
            className="relative p-2.5 rounded-xl bg-[#1B2742] hover:bg-[#334155] border border-[#334155] text-white transition-colors cursor-pointer"
            aria-label="Open notifications drawer"
          >
            <Bell className="w-4 h-4 text-[#D9B68F]" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D9B68F] text-[#243354] text-[10px] font-black flex items-center justify-center shadow-xs">
                {unreadCount}
              </span>
            )}
          </button>

          {/* User Profile Pill */}
          <div className="flex items-center gap-2.5 pl-2 border-l border-[#334155]">
            <div className="relative">
              <div className="w-8 h-8 rounded-xl bg-[#D9B68F] text-[#243354] font-black text-xs flex items-center justify-center shadow-xs">
                GA
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#22C55E] ring-2 ring-[#243354]" />
            </div>
            <div className="hidden lg:flex flex-col text-left">
              <span className="text-xs font-bold text-white leading-tight">Gagan A</span>
              <span className="text-[10px] font-medium text-[#D9B68F] leading-tight">
                Full-Stack Lead
              </span>
            </div>
          </div>
        </div>
      </header>
    );
  };

  /* =========================================================================
     Subcomponent: Left Sidebar (Dark #243354)
     ========================================================================= */

  const renderSidebar = () => {
    return (
      <aside className="w-64 bg-[#243354] border-r border-[#1B2742] flex flex-col justify-between p-3 select-none flex-shrink-0">
        <div className="flex flex-col gap-1">
          <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-[#D9B68F]/80">
            Navigation
          </div>

          <button
            type="button"
            className="flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium text-[#CBD5E1] hover:bg-[#1B2742] hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <MessageSquare className="w-4 h-4 text-[#CBD5E1]" />
              Messages
            </span>
            <span className="px-1.5 py-0.5 rounded-full bg-[#1B2742] text-[#D9B68F] text-[10px] font-bold">
              3
            </span>
          </button>

          <button
            type="button"
            className="flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium text-[#CBD5E1] hover:bg-[#1B2742] hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Users className="w-4 h-4 text-[#CBD5E1]" />
              Teams & channels
            </span>
          </button>

          <button
            type="button"
            className="flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium text-[#CBD5E1] hover:bg-[#1B2742] hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <FolderOpen className="w-4 h-4 text-[#CBD5E1]" />
              Shared files
            </span>
          </button>

          <button
            type="button"
            className="flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium text-[#CBD5E1] hover:bg-[#1B2742] hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Video className="w-4 h-4 text-[#CBD5E1]" />
              Meetings
            </span>
            <span className="px-1.5 py-0.5 rounded-full bg-[#D9B68F] text-[#243354] text-[10px] font-bold">
              Live
            </span>
          </button>

          <button
            type="button"
            className="flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium text-[#CBD5E1] hover:bg-[#1B2742] hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-[#CBD5E1]" />
              Calendar
            </span>
          </button>

          {/* Active Tasks Menu */}
          <button
            type="button"
            className="flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold bg-[#D9B68F] text-[#243354] shadow-sm transition-all"
          >
            <span className="flex items-center gap-2.5">
              <CheckSquare className="w-4 h-4 text-[#243354]" />
              Tasks
            </span>
            <span className="px-1.5 py-0.5 rounded-full bg-[#243354] text-[#D9B68F] text-[10px] font-bold">
              {tasks.length}
            </span>
          </button>
        </div>

        {/* Bottom Organization Summary */}
        <div className="pt-3 border-t border-[#1B2742] flex flex-col gap-2">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#1B2742] border border-[#334155]/60">
            <div className="w-2 h-2 rounded-full bg-[#22C55E]" />
            <div className="flex flex-col text-left">
              <span className="text-[11px] font-bold text-white leading-none">
                Lume-Connect Workspace
              </span>
              <span className="text-[10px] text-[#D9B68F] mt-0.5">
                Supabase Realtime Live
              </span>
            </div>
          </div>

          <button
            type="button"
            className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-[#CBD5E1] hover:bg-[#1B2742] hover:text-white transition-colors"
          >
            <Settings className="w-4 h-4 text-[#CBD5E1]" />
            Organization Settings
          </button>
        </div>
      </aside>
    );
  };

  /* =========================================================================
     Subcomponent: Kanban Task Board Content (5 Columns)
     ========================================================================= */

  const renderKanbanBoard = (onTaskClick?: (task: Task) => void) => {
    return (
      <div className="flex-1 flex flex-col min-w-0 bg-[#F8FAFC] overflow-hidden">
        {/* Board Subheader: Title, Filter Pills, and + New Task button */}
        <div className="px-6 py-4 bg-white border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4 flex-shrink-0">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-bold text-[#243354]">Tasks & Sprint Board</h1>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/60">
                Sprint 1
              </span>
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              10 cards • High-priority roadmap tracking for TravLume Connect
            </p>
          </div>

          {/* Controls: Filter Pills & Action */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Assignee Filter */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-medium text-[#243354]">
              <User className="w-3.5 h-3.5 text-[#64748B]" />
              <select
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="bg-transparent text-xs font-medium text-[#243354] focus:outline-hidden cursor-pointer"
                aria-label="Filter by Assignee"
              >
                <option value="All">All Assignees</option>
                <option value="Gagan A">Gagan A</option>
                <option value="Arya Kanduri">Arya Kanduri</option>
                <option value="Kavana TS">Kavana TS</option>
                <option value="gk Mahalakshmi">gk Mahalakshmi</option>
              </select>
            </div>

            {/* Priority Filter */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs font-medium text-[#243354]">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#64748B]" />
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="bg-transparent text-xs font-medium text-[#243354] focus:outline-hidden cursor-pointer"
                aria-label="Filter by Priority"
              >
                <option value="All">All Priorities</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            {/* + New Task Primary Button (#D9B68F fill, #243354 text) */}
            <button
              type="button"
              onClick={() => setNewTaskModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#243354]" />
              + New Task
            </button>
          </div>
        </div>

        {/* 5 Horizontal Columns */}
        <div className="flex-1 p-6 overflow-x-auto overflow-y-auto">
          <div className="flex gap-4 min-w-[1100px] h-full items-start">
            {COLUMNS.map((col) => {
              const colTasks = filteredTasks.filter((t) => t.status === col.id);
              return (
                <div
                  key={col.id}
                  className="w-72 flex-shrink-0 flex flex-col max-h-full bg-[#F1F5F9]/80 rounded-2xl border border-[#E2E8F0] p-3 shadow-2xs"
                >
                  {/* Column Header */}
                  <div className="flex items-center justify-between pb-3 px-1 border-b border-[#E2E8F0]">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#243354]">
                        {col.label}
                      </span>
                      <span className="w-5 h-5 rounded-full bg-[#243354] text-[#D9B68F] text-[10px] font-bold flex items-center justify-center">
                        {colTasks.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNewTaskStatus(col.id);
                        setNewTaskModalOpen(true);
                      }}
                      className="p-1 rounded-md text-[#64748B] hover:text-[#243354] hover:bg-white transition-colors cursor-pointer"
                      title={`Add task to ${col.label}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Cards Stack */}
                  <div className="flex-1 overflow-y-auto pt-3 flex flex-col gap-3 pr-0.5">
                    {colTasks.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[#94A3B8] border border-dashed border-[#CBD5E1] rounded-xl">
                        No tasks in {col.label}
                      </div>
                    ) : (
                      colTasks.map((task) => (
                        <div
                          key={task.id}
                          onClick={() => {
                            if (onTaskClick) onTaskClick(task);
                            else setActiveTask(task);
                          }}
                          className="group p-3.5 bg-white rounded-xl border border-[#E2E8F0] hover:border-[#D9B68F] hover:shadow-md transition-all cursor-pointer flex flex-col gap-2.5 relative"
                        >
                          {/* Top: Task ID + Priority Badge */}
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-bold text-[#64748B]">
                              {task.id}
                            </span>
                            <PriorityBadge priority={task.priority} />
                          </div>

                          {/* Task Title */}
                          <h3 className="text-xs font-bold text-[#243354] leading-snug group-hover:text-[#1b2742] transition-colors line-clamp-2">
                            {task.title}
                          </h3>

                          {/* Subtask completion counter */}
                          {task.subtasks.length > 0 && (
                            <div className="flex items-center gap-1.5 text-[10px] font-medium text-[#64748B]">
                              <CheckSquare className="w-3 h-3 text-[#D9B68F]" />
                              <span>
                                {task.subtasks.filter((s) => s.completed).length}/
                                {task.subtasks.length} subtasks
                              </span>
                            </div>
                          )}

                          {/* Bottom Badges: Assignee & Due Date */}
                          <div className="pt-2 border-t border-[#F1F5F9] flex items-center justify-between gap-2">
                            <AssigneeBadge assignee={task.assignee} />

                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B]">
                              <Calendar className="w-3 h-3 text-[#64748B]" />
                              {task.dueDate}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  /* =========================================================================
     Subcomponent: Task Detail Modal (640px, 45% #243354 backdrop)
     ========================================================================= */

  const renderTaskDetailModal = (taskToRender: Task, onClose?: () => void) => {
    const handleClose = onClose || (() => setActiveTask(null));
    const completedCount = taskToRender.subtasks.filter((s) => s.completed).length;

    return (
      <div
        onClick={handleClose}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#243354]/45 backdrop-blur-xs animate-in fade-in duration-150"
      >
        <div
          className="w-full max-w-[640px] bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden flex flex-col max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#1B2742] text-[#D9B68F] border border-[#334155]">
                {taskToRender.id}
              </span>
              <span className="text-xs text-[#CBD5E1]">Ticket Detail View</span>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 rounded-lg text-[#CBD5E1] hover:text-white hover:bg-[#1B2742] transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Modal Body */}
          <div className="p-6 overflow-y-auto flex flex-col gap-5">
            {/* Title & Status */}
            <div className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-4">
                <h2 className="text-base font-bold text-[#243354] leading-snug">
                  {taskToRender.title}
                </h2>
                {/* Status Selector */}
                <select
                  value={taskToRender.status}
                  onChange={(e) =>
                    handleUpdateTaskStatus(taskToRender.id, e.target.value as TaskStatus)
                  }
                  className="px-2.5 py-1 rounded-xl text-xs font-bold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F] cursor-pointer focus:outline-hidden"
                  aria-label="Change status"
                >
                  {COLUMNS.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Metadata Badges row */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#64748B]">Assignee:</span>
                  <AssigneeBadge assignee={taskToRender.assignee} />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#64748B]">Priority:</span>
                  <PriorityBadge priority={taskToRender.priority} />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-[#64748B]">Due:</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F1F5F9] text-[#243354] border border-[#E2E8F0]">
                    <Calendar className="w-3 h-3 text-[#243354]" />
                    {taskToRender.dueDate}
                  </span>
                </div>
              </div>
            </div>

            {/* Description */}
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-1.5">
                Description
              </span>
              <p className="text-xs text-[#334155] leading-relaxed">
                {taskToRender.description}
              </p>
            </div>

            {/* Interactive Subtask Checklist */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#243354]">
                  Subtask Checklist ({completedCount}/{taskToRender.subtasks.length})
                </span>
                <span className="text-[11px] font-medium text-[#64748B]">
                  {Math.round((completedCount / (taskToRender.subtasks.length || 1)) * 100)}% complete
                </span>
              </div>

              {/* Progress bar */}
              <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#D9B68F] transition-all duration-300"
                  style={{
                    width: `${(completedCount / (taskToRender.subtasks.length || 1)) * 100}%`,
                  }}
                />
              </div>

              <div className="flex flex-col gap-1.5 pt-1">
                {taskToRender.subtasks.map((subtask) => (
                  <label
                    key={subtask.id}
                    className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={subtask.completed}
                      onChange={() => handleToggleSubtask(taskToRender.id, subtask.id)}
                      className="w-4 h-4 rounded text-[#243354] focus:ring-[#D9B68F] accent-[#243354] cursor-pointer"
                    />
                    <span
                      className={`text-xs ${
                        subtask.completed
                          ? "line-through text-[#94A3B8]"
                          : "text-[#243354] font-medium"
                      }`}
                    >
                      {subtask.title}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Activity Comments Thread */}
            <div className="flex flex-col gap-3 pt-2 border-t border-[#E2E8F0]">
              <span className="text-xs font-bold text-[#243354]">Activity & Comments</span>

              <div className="flex flex-col gap-3 max-h-48 overflow-y-auto pr-1">
                {taskToRender.comments.length === 0 ? (
                  <span className="text-xs text-[#94A3B8] italic">
                    No comments yet. Start the conversation below.
                  </span>
                ) : (
                  taskToRender.comments.map((comment) => (
                    <div
                      key={comment.id}
                      className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col gap-1 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-[#243354]">{comment.author}</span>
                        <span className="text-[10px] text-[#94A3B8]">{comment.timestamp}</span>
                      </div>
                      <p className="text-[#475569]">{comment.text}</p>
                    </div>
                  ))
                )}
              </div>

              {/* Add Comment Input */}
              <form onSubmit={handleAddComment} className="flex items-center gap-2 mt-1">
                <input
                  type="text"
                  placeholder="Add a comment or sprint update..."
                  value={newCommentText}
                  onChange={(e) => setNewCommentText(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl text-xs bg-[#F8FAFC] border border-[#E2E8F0] text-[#243354] focus:outline-hidden focus:border-[#D9B68F]"
                />
                <button
                  type="submit"
                  disabled={!newCommentText.trim()}
                  className="px-3 py-2 rounded-xl bg-[#243354] hover:bg-[#1B2742] disabled:opacity-40 text-[#D9B68F] font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  };

  /* =========================================================================
     Subcomponent: Slide-Over Notifications Drawer (420px, Right-aligned)
     ========================================================================= */

  const renderNotificationsDrawer = (onClose?: () => void) => {
    const handleClose = onClose || (() => setNotificationsDrawerOpen(false));

    return (
      <aside
        className="w-[420px] h-full bg-white border-l border-[#E2E8F0] shadow-2xl flex flex-col z-40 select-none flex-shrink-0 animate-in slide-in-from-right duration-200"
        aria-label="Activity Notifications Drawer"
      >
        {/* Drawer Header */}
        <div className="p-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#D9B68F]" />
            <h2 className="text-sm font-bold">Activity & Notifications</h2>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#D9B68F] text-[#243354] text-[10px] font-black">
                {unreadCount} new
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-[#CBD5E1] hover:text-white hover:bg-[#1B2742] transition-colors cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Filters & Mark all as read */}
        <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(["All", "Unread", "Mentions"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setNotificationTab(tab)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  notificationTab === tab
                    ? "bg-[#243354] text-[#D9B68F]"
                    : "text-[#64748B] hover:text-[#243354]"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleMarkAllAsRead}
            className="text-[11px] font-semibold text-[#243354] hover:text-[#D9B68F] transition-colors cursor-pointer"
          >
            Mark all as read
          </button>
        </div>

        {/* Notification Items List */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {filteredNotifications.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#94A3B8]">
              No notifications to display in this view.
            </div>
          ) : (
            filteredNotifications.map((item) => (
              <div
                key={item.id}
                className={`p-3.5 rounded-xl border transition-all flex flex-col gap-2 ${
                  item.unread
                    ? "bg-[#F5EBE0]/40 border-[#D9B68F]/60 shadow-2xs"
                    : "bg-white border-[#E2E8F0]"
                }`}
              >
                {/* Item Top: Icon + Title + Unread Dot */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {item.type === "mention" && (
                      <span className="w-6 h-6 rounded-lg bg-[#243354] text-[#D9B68F] flex items-center justify-center text-xs font-bold">
                        @
                      </span>
                    )}
                    {item.type === "message" && (
                      <span className="w-6 h-6 rounded-lg bg-[#334155] text-[#D9B68F] flex items-center justify-center">
                        <MessageSquare className="w-3.5 h-3.5" />
                      </span>
                    )}
                    {item.type === "meeting" && (
                      <span className="w-6 h-6 rounded-lg bg-[#243354] text-[#D9B68F] flex items-center justify-center">
                        <Video className="w-3.5 h-3.5" />
                      </span>
                    )}
                    {item.type === "assignment" && (
                      <span className="w-6 h-6 rounded-lg bg-[#D9B68F] text-[#243354] flex items-center justify-center">
                        <CheckSquare className="w-3.5 h-3.5" />
                      </span>
                    )}

                    <span className="text-xs font-bold text-[#243354] leading-snug">
                      {item.title}
                    </span>
                  </div>

                  {item.unread && (
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-[#D9B68F] flex-shrink-0 mt-1 shadow-2xs"
                      title="Unread notification"
                    />
                  )}
                </div>

                {/* Description Preview */}
                <p className="text-xs text-[#475569] leading-relaxed pl-8">
                  {item.description}
                </p>

                {/* Meeting Invite Actions (Join & Decline) */}
                {item.type === "meeting" && item.meetingDetails && (
                  <div className="ml-8 mt-1 p-2.5 rounded-lg bg-white border border-[#D9B68F]/50 flex items-center justify-between gap-3">
                    <div className="flex flex-col">
                      <span className="text-[11px] font-bold text-[#243354]">
                        {item.meetingDetails.platform}
                      </span>
                      <span className="text-[10px] text-[#64748B]">
                        {item.meetingDetails.scheduledTime}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleJoinMeeting(item.meetingDetails!.roomName)}
                        className="px-3 py-1 rounded-lg bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-2xs transition-colors cursor-pointer"
                      >
                        Join
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeclineMeeting(item.id)}
                        className="px-2.5 py-1 rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#64748B] hover:text-[#243354] font-medium text-xs transition-colors cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}

                {/* Timestamp */}
                <div className="pl-8 text-[10px] font-medium text-[#94A3B8]">
                  {item.timestamp}
                </div>
              </div>
            ))
          )}
        </div>
      </aside>
    );
  };

  /* =========================================================================
     Subcomponent: Centered Global Search Overlay (700px, 6 Grouped Sections)
     ========================================================================= */

  const renderGlobalSearchOverlay = (onClose?: () => void) => {
    const handleClose = onClose || (() => setSearchOverlayOpen(false));

    return (
      <div
        onClick={handleClose}
        className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-[#243354]/45 backdrop-blur-xs animate-in fade-in duration-150"
      >
        <div
          className="w-full max-w-[700px] bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden flex flex-col max-h-[82vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Search Input Bar */}
          <div className="p-4 bg-[#243354] border-b border-[#1B2742] flex items-center gap-3">
            <Search className="w-5 h-5 text-[#D9B68F] flex-shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search messages, people, tasks, and files... (⌘K)"
              className="flex-1 bg-transparent text-white placeholder-[#94A3B8] text-sm font-medium focus:outline-hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="p-1 rounded-md text-[#94A3B8] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              className="px-2 py-0.5 rounded bg-[#1B2742] border border-[#334155] text-[10px] font-mono font-bold text-[#D9B68F] hover:bg-[#334155] cursor-pointer"
            >
              ESC
            </button>
          </div>

          {/* Category Filter Pills */}
          <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center gap-1.5 overflow-x-auto">
            {[
              "All",
              "Messages",
              "Employees",
              "Teams/Channels",
              "Files",
              "Tasks",
              "Meetings",
            ].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSearchCategoryFilter(cat)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer flex-shrink-0 ${
                  searchCategoryFilter === cat
                    ? "bg-[#243354] text-[#D9B68F]"
                    : "text-[#64748B] hover:text-[#243354] hover:bg-white"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* 6 Grouped Sections */}
          <div className="p-4 overflow-y-auto flex flex-col gap-4">
            {(
              [
                "Messages",
                "Employees",
                "Teams/Channels",
                "Files",
                "Tasks",
                "Meetings",
              ] as const
            ).map((categoryName) => {
              const items = groupedSearchResults[categoryName] || [];
              if (items.length === 0) return null;

              return (
                <div key={categoryName} className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] px-1">
                    {categoryName} ({items.length})
                  </span>

                  <div className="flex flex-col gap-1">
                    {items.map((result) => (
                      <div
                        key={result.id}
                        onClick={() => {
                          if (result.taskId) {
                            const found = tasks.find((t) => t.id === result.taskId);
                            if (found) {
                              setActiveTask(found);
                              setSearchOverlayOpen(false);
                            }
                          } else {
                            setToastMessage(`Navigating to ${result.title}...`);
                            setSearchOverlayOpen(false);
                          }
                        }}
                        className="p-2.5 rounded-xl hover:bg-[#F5EBE0]/60 border border-transparent hover:border-[#D9B68F]/50 transition-colors cursor-pointer flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {categoryName === "Messages" && (
                            <MessageSquare className="w-4 h-4 text-[#243354] flex-shrink-0" />
                          )}
                          {categoryName === "Employees" && (
                            <User className="w-4 h-4 text-[#243354] flex-shrink-0" />
                          )}
                          {categoryName === "Teams/Channels" && (
                            <Users className="w-4 h-4 text-[#243354] flex-shrink-0" />
                          )}
                          {categoryName === "Files" && (
                            <FileText className="w-4 h-4 text-[#243354] flex-shrink-0" />
                          )}
                          {categoryName === "Tasks" && (
                            <CheckSquare className="w-4 h-4 text-[#243354] flex-shrink-0" />
                          )}
                          {categoryName === "Meetings" && (
                            <Video className="w-4 h-4 text-[#243354] flex-shrink-0" />
                          )}

                          <div className="flex flex-col min-w-0">
                            <span className="text-xs font-bold text-[#243354] truncate">
                              {result.title}
                            </span>
                            <span className="text-[11px] text-[#64748B] truncate">
                              {result.subtitle}
                            </span>
                          </div>
                        </div>

                        {result.badge && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#F1F5F9] text-[#243354] border border-[#E2E8F0] flex-shrink-0">
                            {result.badge}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            {filteredSearchResults.length === 0 && (
              <div className="py-12 text-center text-xs text-[#94A3B8]">
                No matching results found for &ldquo;{searchQuery}&rdquo;.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  /* =========================================================================
     Subcomponent: Create New Task Modal
     ========================================================================= */

  const renderNewTaskModal = () => {
    if (!newTaskModalOpen) return null;

    return (
      <div
        onClick={() => setNewTaskModalOpen(false)}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#243354]/45 backdrop-blur-xs animate-in fade-in duration-150"
      >
        <div
          className="w-full max-w-[520px] bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#D9B68F]" />
              Create New Sprint Task
            </h2>
            <button
              type="button"
              onClick={() => setNewTaskModalOpen(false)}
              className="p-1 rounded-md text-[#CBD5E1] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleCreateTask} className="p-6 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#243354]">Task Title *</label>
              <input
                type="text"
                required
                placeholder="e.g. Implement WebRTC audio dock"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                className="px-3 py-2 rounded-xl text-xs bg-[#F8FAFC] border border-[#E2E8F0] text-[#243354] focus:outline-hidden focus:border-[#D9B68F]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#243354]">Description</label>
              <textarea
                rows={3}
                placeholder="Provide task scope and acceptance criteria..."
                value={newTaskDescription}
                onChange={(e) => setNewTaskDescription(e.target.value)}
                className="px-3 py-2 rounded-xl text-xs bg-[#F8FAFC] border border-[#E2E8F0] text-[#243354] focus:outline-hidden focus:border-[#D9B68F] resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[#243354]">Assignee</label>
                <select
                  value={newTaskAssignee}
                  onChange={(e) => setNewTaskAssignee(e.target.value)}
                  className="px-3 py-2 rounded-xl text-xs bg-[#F8FAFC] border border-[#E2E8F0] text-[#243354] focus:outline-hidden focus:border-[#D9B68F]"
                >
                  <option value="Gagan A">Gagan A</option>
                  <option value="Arya Kanduri">Arya Kanduri</option>
                  <option value="Kavana TS">Kavana TS</option>
                  <option value="gk Mahalakshmi">gk Mahalakshmi</option>
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[#243354]">Priority</label>
                <select
                  value={newTaskPriority}
                  onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                  className="px-3 py-2 rounded-xl text-xs bg-[#F8FAFC] border border-[#E2E8F0] text-[#243354] focus:outline-hidden focus:border-[#D9B68F]"
                >
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setNewTaskModalOpen(false)}
                className="px-3 py-2 rounded-xl text-xs font-medium text-[#64748B] hover:text-[#243354]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-xs"
              >
                Create Task
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  };

  /* =========================================================================
     Render Mode 1: Figma Export Helper Mode
     Stacks all 4 states simultaneously as distinct 1440 × 900 desktop frames
     Ready for single-click import via html.to.design
     ========================================================================= */

  if (figmaExportMode) {
    const sampleModalTask = tasks.find((t) => t.id === "LUME-104") || tasks[0];

    return (
      <div className="min-h-screen bg-[#0F172A] text-white p-8 flex flex-col items-center gap-12 font-sans select-none">
        {/* Sticky Controller Banner */}
        <div className="sticky top-4 z-50 w-full max-w-[1440px] px-6 py-3.5 rounded-2xl bg-[#243354] border border-[#D9B68F]/40 shadow-2xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#D9B68F] text-[#243354] font-bold flex items-center justify-center text-xs">
              FIG
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                Figma Export Helper Mode
                <span className="px-2 py-0.5 rounded-full bg-[#D9B68F] text-[#243354] text-[10px] font-black">
                  4 Frames Ready
                </span>
              </h2>
              <p className="text-[11px] text-[#CBD5E1]">
                All 4 screens are rendered simultaneously at exact 1440 × 900 px for html.to.design import
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setFigmaExportMode(false)}
              className="px-4 py-2 rounded-xl bg-[#D9B68F] hover:bg-[#c59b6d] text-[#243354] font-bold text-xs shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Switch to Interactive Prototype Mode
            </button>
          </div>
        </div>

        {/* -------------------------------------------------------------
            FRAME 1: Kanban Task Board (1440 × 900)
            ------------------------------------------------------------- */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-md bg-[#243354] text-[#D9B68F] font-mono font-bold text-xs border border-[#D9B68F]/30">
                FRAME 1
              </span>
              <span className="text-sm font-bold text-white">
                Kanban Task Board — Desktop Default (1440 × 900)
              </span>
            </div>
            <span className="text-xs text-[#94A3B8]">1440 × 900 px • 5 Columns</span>
          </div>

          <div
            id="frame-kanban-board"
            className="w-[1440px] h-[900px] bg-[#F8FAFC] rounded-2xl overflow-hidden border border-[#334155] shadow-2xl flex flex-col text-[#243354]"
          >
            {renderTopNavbar()}
            <div className="flex-1 flex overflow-hidden">
              {renderSidebar()}
              {renderKanbanBoard()}
            </div>
          </div>
        </div>

        {/* -------------------------------------------------------------
            FRAME 2: Task Detail Modal View (1440 × 900)
            ------------------------------------------------------------- */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-md bg-[#243354] text-[#D9B68F] font-mono font-bold text-xs border border-[#D9B68F]/30">
                FRAME 2
              </span>
              <span className="text-sm font-bold text-white">
                Task Detail Modal View (1440 × 900)
              </span>
            </div>
            <span className="text-xs text-[#94A3B8]">
              640px Centered Modal over 45% #243354 Backdrop
            </span>
          </div>

          <div
            id="frame-task-detail-modal"
            className="w-[1440px] h-[900px] bg-[#F8FAFC] rounded-2xl overflow-hidden border border-[#334155] shadow-2xl relative flex flex-col text-[#243354]"
          >
            {renderTopNavbar()}
            <div className="flex-1 flex overflow-hidden">
              {renderSidebar()}
              {renderKanbanBoard()}
            </div>

            {/* Simulated Centered Modal */}
            <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-[#243354]/45 backdrop-blur-xs">
              <div className="w-[640px] bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden flex flex-col max-h-[820px]">
                {/* Header */}
                <div className="px-6 py-4 bg-[#243354] text-white flex items-center justify-between border-b border-[#1B2742]">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#1B2742] text-[#D9B68F] border border-[#334155]">
                      {sampleModalTask.id}
                    </span>
                    <span className="text-xs text-[#CBD5E1]">Ticket Detail View</span>
                  </div>
                  <div className="p-1.5 rounded-lg text-[#CBD5E1]">
                    <X className="w-4 h-4" />
                  </div>
                </div>

                {/* Body */}
                <div className="p-6 overflow-y-auto flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-4">
                      <h2 className="text-base font-bold text-[#243354] leading-snug">
                        {sampleModalTask.title}
                      </h2>
                      <span className="px-2.5 py-1 rounded-xl text-xs font-bold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]">
                        In Progress
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-[#64748B]">Assignee:</span>
                        <AssigneeBadge assignee={sampleModalTask.assignee} />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-[#64748B]">Priority:</span>
                        <PriorityBadge priority={sampleModalTask.priority} />
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs text-[#64748B]">Due:</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#F1F5F9] text-[#243354] border border-[#E2E8F0]">
                          <Calendar className="w-3 h-3 text-[#243354]" />
                          {sampleModalTask.dueDate}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Description */}
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] block mb-1">
                      Description
                    </span>
                    <p className="text-xs text-[#334155] leading-relaxed">
                      {sampleModalTask.description}
                    </p>
                  </div>

                  {/* Subtask Checklist */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#243354]">
                        Subtask Checklist (4/5)
                      </span>
                      <span className="text-[11px] font-medium text-[#64748B]">80% complete</span>
                    </div>
                    <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                      <div className="h-full bg-[#D9B68F] w-[80%]" />
                    </div>
                    <div className="flex flex-col gap-1.5 pt-1">
                      {sampleModalTask.subtasks.map((st, idx) => (
                        <div
                          key={st.id}
                          className="flex items-center gap-2.5 p-2 rounded-lg bg-[#F8FAFC]"
                        >
                          <input
                            type="checkbox"
                            checked={idx < 4}
                            readOnly
                            className="w-4 h-4 rounded text-[#243354] accent-[#243354]"
                          />
                          <span
                            className={`text-xs ${
                              idx < 4
                                ? "line-through text-[#94A3B8]"
                                : "text-[#243354] font-medium"
                            }`}
                          >
                            {st.title}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Comments Thread */}
                  <div className="flex flex-col gap-2.5 pt-2 border-t border-[#E2E8F0]">
                    <span className="text-xs font-bold text-[#243354]">Activity & Comments</span>
                    <div className="flex flex-col gap-2">
                      {sampleModalTask.comments.map((c) => (
                        <div
                          key={c.id}
                          className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col gap-1 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[#243354]">{c.author}</span>
                            <span className="text-[10px] text-[#94A3B8]">{c.timestamp}</span>
                          </div>
                          <p className="text-[#475569]">{c.text}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* -------------------------------------------------------------
            FRAME 3: Notifications Drawer Open (1440 × 900)
            ------------------------------------------------------------- */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-md bg-[#243354] text-[#D9B68F] font-mono font-bold text-xs border border-[#D9B68F]/30">
                FRAME 3
              </span>
              <span className="text-sm font-bold text-white">
                Notifications / Activity Drawer View (1440 × 900)
              </span>
            </div>
            <span className="text-xs text-[#94A3B8]">
              420px Right Slide-Over with Jitsi Invite & Unread Dots
            </span>
          </div>

          <div
            id="frame-notifications-drawer"
            className="w-[1440px] h-[900px] bg-[#F8FAFC] rounded-2xl overflow-hidden border border-[#334155] shadow-2xl relative flex flex-col text-[#243354]"
          >
            {renderTopNavbar()}
            <div className="flex-1 flex overflow-hidden">
              {renderSidebar()}
              {renderKanbanBoard()}
              {renderNotificationsDrawer()}
            </div>
          </div>
        </div>

        {/* -------------------------------------------------------------
            FRAME 4: Global Search Overlay (1440 × 900)
            ------------------------------------------------------------- */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between px-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-md bg-[#243354] text-[#D9B68F] font-mono font-bold text-xs border border-[#D9B68F]/30">
                FRAME 4
              </span>
              <span className="text-sm font-bold text-white">
                Global Search Command Palette (1440 × 900)
              </span>
            </div>
            <span className="text-xs text-[#94A3B8]">
              700px Centered Overlay with 6 Grouped Result Sections
            </span>
          </div>

          <div
            id="frame-global-search-overlay"
            className="w-[1440px] h-[900px] bg-[#F8FAFC] rounded-2xl overflow-hidden border border-[#334155] shadow-2xl relative flex flex-col text-[#243354]"
          >
            {renderTopNavbar()}
            <div className="flex-1 flex overflow-hidden">
              {renderSidebar()}
              {renderKanbanBoard()}
            </div>

            {/* Centered Command Palette */}
            <div className="absolute inset-0 z-30 flex items-start justify-center pt-16 px-4 bg-[#243354]/45 backdrop-blur-xs">
              <div className="w-[700px] bg-white rounded-2xl shadow-2xl border border-[#E2E8F0] overflow-hidden flex flex-col max-h-[780px]">
                {/* Search Bar */}
                <div className="p-4 bg-[#243354] border-b border-[#1B2742] flex items-center gap-3">
                  <Search className="w-5 h-5 text-[#D9B68F] flex-shrink-0" />
                  <input
                    type="text"
                    readOnly
                    value="prototype"
                    className="flex-1 bg-transparent text-white placeholder-[#94A3B8] text-sm font-medium focus:outline-hidden"
                  />
                  <kbd className="px-2 py-0.5 rounded bg-[#1B2742] border border-[#334155] text-[10px] font-mono font-bold text-[#D9B68F]">
                    ⌘K
                  </kbd>
                </div>

                {/* Category Filter Pills */}
                <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center gap-1.5">
                  {[
                    "All",
                    "Messages",
                    "Employees",
                    "Teams/Channels",
                    "Files",
                    "Tasks",
                    "Meetings",
                  ].map((cat, idx) => (
                    <span
                      key={cat}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                        idx === 0
                          ? "bg-[#243354] text-[#D9B68F]"
                          : "text-[#64748B] bg-white border border-[#E2E8F0]"
                      }`}
                    >
                      {cat}
                    </span>
                  ))}
                </div>

                {/* 6 Grouped Sections */}
                <div className="p-4 overflow-y-auto flex flex-col gap-3">
                  {(
                    [
                      "Messages",
                      "Employees",
                      "Teams/Channels",
                      "Files",
                      "Tasks",
                      "Meetings",
                    ] as const
                  ).map((categoryName) => {
                    const items = groupedSearchResults[categoryName] || [];
                    if (items.length === 0) return null;

                    return (
                      <div key={categoryName} className="flex flex-col gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                          {categoryName}
                        </span>

                        <div className="flex flex-col gap-1">
                          {items.slice(0, 1).map((result) => (
                            <div
                              key={result.id}
                              className="p-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2">
                                <CheckSquare className="w-3.5 h-3.5 text-[#243354]" />
                                <div className="flex flex-col">
                                  <span className="text-xs font-bold text-[#243354]">
                                    {result.title}
                                  </span>
                                  <span className="text-[10px] text-[#64748B]">
                                    {result.subtitle}
                                  </span>
                                </div>
                              </div>
                              {result.badge && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white text-[#243354] border border-[#E2E8F0]">
                                  {result.badge}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* =========================================================================
     Render Mode 2: Interactive Desktop Prototype (1440 × 900 Shell)
     Clicking items dynamically toggles Modals, Drawers, Filters & State
     ========================================================================= */

  return (
    <div className="w-full min-h-screen bg-[#F8FAFC] flex flex-col font-sans select-none relative">
      {/* Figma Export Toggle Floater */}
      <div className="fixed bottom-4 right-4 z-50">
        <button
          type="button"
          onClick={() => setFigmaExportMode(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#243354] text-[#D9B68F] hover:bg-[#1B2742] border border-[#D9B68F]/50 shadow-2xl font-bold text-xs transition-all cursor-pointer hover:scale-105"
          title="Switch to 4-frame Figma Export Layout"
        >
          <Sparkles className="w-3.5 h-3.5 text-[#D9B68F]" />
          <span>Figma Export Layout (4 Frames)</span>
        </button>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-xl bg-[#243354] text-[#F8FAFC] border border-[#D9B68F]/60 shadow-xl text-xs font-semibold flex items-center gap-2 animate-in slide-in-from-top-2 duration-150">
          <CheckCircle2 className="w-4 h-4 text-[#D9B68F]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Top Navbar */}
      {renderTopNavbar()}

      {/* Main Workspace Body */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar */}
        {renderSidebar()}

        {/* Center Kanban Board */}
        {renderKanbanBoard((task) => setActiveTask(task))}

        {/* Notifications Slide-Over Drawer */}
        {notificationsDrawerOpen && renderNotificationsDrawer()}
      </div>

      {/* Active Task Detail Modal */}
      {activeTask && renderTaskDetailModal(activeTask)}

      {/* Global Search Overlay (⌘K) */}
      {searchOverlayOpen && renderGlobalSearchOverlay()}

      {/* New Task Creation Modal */}
      {renderNewTaskModal()}
    </div>
  );
}
