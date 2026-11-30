"use client";

import Link from "next/link";
import {
  Bell,
  Calendar,
  CheckSquare,
  FolderOpen,
  MessageSquare,
  Moon,
  Settings,
  Sun,
  Video,
  X,
} from "lucide-react";
import { WorkspaceNavId, WorkspaceTheme } from "@/lib/supabase/types";

export const WORKSPACE_NAV_ITEMS: {
  id: WorkspaceNavId;
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: "activity",
    label: "Activity",
    href: "/organization/dashboard?view=activity",
    icon: Bell,
  },
  {
    id: "chat",
    label: "Chat",
    href: "/organization/dashboard?view=chat",
    icon: MessageSquare,
  },
  {
    id: "meet",
    label: "Meet",
    href: "/organization/dashboard?view=meet",
    icon: Video,
  },
  {
    id: "calendar",
    label: "Calendar",
    href: "/organization/dashboard?view=calendar",
    icon: Calendar,
  },
  {
    id: "tasks",
    label: "Tasks",
    href: "/organization/dashboard?view=tasks",
    icon: CheckSquare,
  },
  {
    id: "files",
    label: "Files",
    href: "/organization/dashboard?view=files",
    icon: FolderOpen,
  },
  {
    id: "settings",
    label: "Settings",
    href: "/organization/dashboard?view=settings",
    icon: Settings,
  },
];

interface WorkspaceSidebarProps {
  activeNav: WorkspaceNavId;
  theme: WorkspaceTheme;
  onToggleTheme: () => void;
  unreadCounts?: Partial<Record<WorkspaceNavId, number>>;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function WorkspaceSidebar({
  activeNav,
  theme,
  onToggleTheme,
  unreadCounts = { activity: 3, chat: 5 },
  mobileOpen = false,
  onCloseMobile,
}: WorkspaceSidebarProps) {
  const railContent = (
    <div className="flex flex-col h-full justify-between p-2 gap-4 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] select-none">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-2 pt-2 pb-1 lg:hidden">
          <span className="text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
            Workspace
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1.5 rounded-lg text-[#475569] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:bg-[#243354] cursor-pointer"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav aria-label="Workspace Navigation" className="flex flex-col gap-1">
          {WORKSPACE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            const unread = unreadCounts[item.id] ?? 0;

            return (
              <Link
                key={item.id}
                href={item.href}
                onClick={onCloseMobile}
                aria-current={isActive ? "page" : undefined}
                className={`group relative flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all border ${
                  isActive
                    ? "bg-[#F5EBE0] text-[#243354] border-[#D9B68F]/50 dark:bg-[#243354] dark:text-[#D9B68F] dark:border-[#334155] shadow-2xs"
                    : "border-transparent text-[#475569] hover:text-[#243354] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:text-[#F8FAFC] dark:hover:bg-[#243354]/60"
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#243354] dark:bg-[#D9B68F]"
                  />
                )}

                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 flex-shrink-0 transition-colors ${
                      isActive
                        ? "text-[#243354] dark:text-[#D9B68F]"
                        : "text-[#64748B] group-hover:text-[#243354] dark:text-[#CBD5E1] dark:group-hover:text-[#F8FAFC]"
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>

                {unread > 0 && (
                  <span
                    className={`ml-2 inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold ${
                      isActive
                        ? "bg-[#243354] text-[#F8FAFC] dark:bg-[#D9B68F] dark:text-[#0F172A]"
                        : "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]"
                    }`}
                  >
                    {unread > 99 ? "99+" : unread}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Bottom Theme Switcher */}
      <div className="pt-2 border-t border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold text-[#475569] hover:text-[#243354] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:text-[#F8FAFC] dark:hover:bg-[#243354] transition-colors cursor-pointer"
          aria-label={`Switch to ${theme === "dark" ? "Light" : "Dark"} mode`}
        >
          <span className="flex items-center gap-2.5">
            {theme === "dark" ? (
              <Sun className="w-4 h-4 text-[#D9B68F]" />
            ) : (
              <Moon className="w-4 h-4 text-[#243354]" />
            )}
            <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>
          </span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] dark:bg-[#243354] dark:text-[#CBD5E1] dark:border-[#334155]">
            {theme}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent left rail */}
      <aside className="hidden lg:block w-56 flex-shrink-0 sticky top-16 h-[calc(100vh-4rem)]">
        {railContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Workspace navigation drawer"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full shadow-2xl">
            {railContent}
          </aside>
        </div>
      )}
    </>
  );
}
