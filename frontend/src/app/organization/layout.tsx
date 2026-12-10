"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  getCurrentUser,
  getVerifiedSession,
  logoutUser,
} from "@/lib/supabase/service";
import {
  WorkspacePresenceProvider,
  useWorkspacePresence,
} from "@/lib/supabase/presence";
import {
  AuthUser,
  PresenceStatus,
  WorkspaceNavId,
  WorkspaceTheme,
} from "@/lib/supabase/types";
import { TravlumeBrand } from "@/components/TravlumeBrand";
import {
  PRESENCE_STATUS_CONFIG,
  PresenceBadge,
} from "@/components/PresenceBadge";
import {
  WORKSPACE_NAV_ITEMS,
  WorkspaceSidebar,
} from "@/components/WorkspaceSidebar";
import {
  ChevronDown,
  LogOut,
  Menu,
  Search,
  X,
} from "lucide-react";

const THEME_STORAGE_KEY = "lume_workspace_theme";
const PRESENCE_OPTIONS: PresenceStatus[] = [
  "available",
  "busy",
  "in_meeting",
  "offline",
];

function getInitialTheme(): WorkspaceTheme {
  if (typeof window === "undefined") return "light";
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // ignore
  }
  return "light";
}

function isValidNavId(val: string | null): val is WorkspaceNavId {
  return (
    val === "activity" ||
    val === "chat" ||
    val === "meet" ||
    val === "calendar" ||
    val === "tasks" ||
    val === "files" ||
    val === "settings"
  );
}

function WorkspaceShellInner({
  user,
  theme,
  onToggleTheme,
  children,
}: {
  user: AuthUser | null;
  theme: WorkspaceTheme;
  onToggleTheme: () => void;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const viewParam = searchParams.get("view");
  const isChatRoute = pathname.startsWith("/organization/chat");

  const activeNav: WorkspaceNavId = pathname.startsWith("/organization/tasks")
    ? "tasks"
    : pathname.startsWith("/organization/calendar")
    ? "calendar"
    : isChatRoute
    ? "chat"
    : pathname.startsWith("/organization/settings")
    ? "settings"
    : isValidNavId(viewParam)
    ? viewParam
    : "activity";

  const { currentStatus, setPresenceStatus, members, isConnected } =
    useWorkspacePresence();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const statusMenuRef = useRef<HTMLDivElement | null>(null);

  // Close presence dropdown on outside click
  useEffect(() => {
    if (!statusMenuOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (
        statusMenuRef.current &&
        !statusMenuRef.current.contains(e.target as Node)
      ) {
        setStatusMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClick);
    return () => window.removeEventListener("mousedown", handleClick);
  }, [statusMenuOpen]);

  // Ctrl+K / Cmd+K global search shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchModalOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setSearchModalOpen(false);
        setStatusMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleLogout = async () => {
    await setPresenceStatus("offline");
    await logoutUser();
    router.push("/superadmin/login");
    router.refresh();
  };

  const displayName = user?.name || user?.email || "Organization";
  const avatarInitial = displayName.charAt(0).toUpperCase();

  const filteredNav = WORKSPACE_NAV_ITEMS.filter((item) =>
    item.label.toLowerCase().includes(searchTerm.toLowerCase())
  );
  const filteredMembers = members.filter(
    (m) =>
      m.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.email.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div
      className={`${
        isChatRoute ? "h-screen overflow-hidden" : "min-h-screen"
      } flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] font-sans transition-colors`}
    >
      {/* Top Workspace Header */}
      <header className="sticky top-0 z-30 h-16 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] shadow-2xs">
        <div className="h-[2px] bg-gradient-to-r from-[#243354] via-[#D9B68F] to-[#243354]" />

        <div className="h-[calc(4rem-2px)] px-4 sm:px-6 flex items-center justify-between gap-4">
          {/* Left: Mobile Drawer Button + Brand */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-[var(--border-subtle)] text-[#475569] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:bg-[#243354] cursor-pointer"
              aria-label="Open workspace navigation"
            >
              <Menu className="w-4 h-4" />
            </button>

            <TravlumeBrand
              variant={theme === "dark" ? "dark" : "light"}
              showSubtitle={false}
            />

            <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/40 dark:bg-[#243354] dark:text-[#D9B68F] dark:border-[#334155]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isConnected ? "bg-[#22C55E]" : "bg-[#94A3B8]"
                }`}
              />
              {isConnected ? "Realtime Live" : "Workspace"}
            </span>
          </div>

          {/* Center: Global Search Trigger (Ctrl+K) */}
          <div className="hidden md:flex flex-1 max-w-md">
            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl text-xs font-medium bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[#64748B] hover:text-[#243354] hover:border-[#D9B68F] dark:text-[#CBD5E1] dark:hover:text-[#F8FAFC] dark:hover:border-[#D9B68F]/60 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1] flex-shrink-0" />
                <span>Search teammates, chats, files, tasks...</span>
              </span>
              <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-mono font-semibold text-[#475569] dark:text-[#CBD5E1]">
                Ctrl+K
              </kbd>
            </button>
          </div>

          {/* Right: Presence Switcher, User Avatar + Dot, Sign Out */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className="md:hidden p-2 rounded-xl border border-[var(--border-subtle)] text-[#475569] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:bg-[#243354] cursor-pointer"
              aria-label="Search workspace"
            >
              <Search className="w-4 h-4" />
            </button>

            {/* Interactive Presence Switcher */}
            <div className="relative" ref={statusMenuRef}>
              <button
                type="button"
                onClick={() => setStatusMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[#D9B68F] transition-colors cursor-pointer"
                aria-haspopup="listbox"
                aria-expanded={statusMenuOpen}
                aria-label="Change presence status"
              >
                <div className="relative flex-shrink-0">
                  <div className="w-8 h-8 rounded-xl bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A] font-bold text-xs flex items-center justify-center shadow-2xs">
                    {avatarInitial}
                  </div>
                  <PresenceBadge
                    status={currentStatus}
                    variant="dot"
                    className="absolute -bottom-0.5 -right-0.5"
                  />
                </div>

                <div className="hidden sm:flex flex-col text-left min-w-0">
                  <span className="text-xs font-bold text-[var(--text-primary)] max-w-[130px] truncate leading-tight">
                    {displayName}
                  </span>
                  <span className="text-[10px] font-medium text-[#64748B] dark:text-[#CBD5E1] leading-tight mt-0.5">
                    {PRESENCE_STATUS_CONFIG[currentStatus].label}
                  </span>
                </div>

                <ChevronDown className="w-3.5 h-3.5 text-[#64748B] dark:text-[#CBD5E1] flex-shrink-0" />
              </button>

              {statusMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Select presence status"
                  className="absolute right-0 mt-2 w-56 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-2 z-50"
                >
                  <div className="px-2.5 py-1.5 border-b border-[var(--border-subtle)] mb-1">
                    <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {displayName}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-[#CBD5E1] truncate">
                      {user?.email || ""}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    {PRESENCE_OPTIONS.map((opt) => {
                      const selected = currentStatus === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            void setPresenceStatus(opt);
                            setStatusMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                            selected
                              ? "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]"
                              : "text-[#475569] hover:bg-[#F5EBE0]/60 dark:text-[#CBD5E1] dark:hover:bg-[#243354]/60"
                          }`}
                        >
                          <PresenceBadge status={opt} variant="pill" size="sm" />
                          {selected && (
                            <span className="text-[10px] font-bold uppercase tracking-wider">
                              Active
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Sign Out */}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#475569] hover:text-red-600 hover:bg-red-50 dark:text-[#CBD5E1] dark:hover:text-red-400 dark:hover:bg-red-950/40 border border-[var(--border-subtle)] transition-all cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Shell Body: Persistent Sidebar + Main Content */}
      <div
        className={`flex-1 flex min-w-0 ${
          isChatRoute ? "min-h-0 overflow-hidden" : ""
        }`}
      >
        <WorkspaceSidebar
          activeNav={activeNav}
          theme={theme}
          onToggleTheme={onToggleTheme}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        {isChatRoute ? (
          <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            {children}
          </main>
        ) : (
          <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
            <div className="max-w-7xl mx-auto">{children}</div>
          </main>
        )}
      </div>

      {/* Global Search Quick Palette Modal */}
      {searchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-slate-950/50 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Global workspace search"
          onClick={() => setSearchModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border-subtle)]">
              <Search className="w-4 h-4 text-[#243354] dark:text-[#D9B68F]" />
              <input
                type="text"
                autoFocus
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Jump to workspace tool or teammate..."
                className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[#64748B] dark:placeholder:text-[#CBD5E1] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchModalOpen(false)}
                className="p-1 rounded-lg text-[#64748B] hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:text-[#F8FAFC] cursor-pointer"
                aria-label="Close search"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 max-h-80 overflow-y-auto space-y-4">
              <div>
                <div className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Workspace Navigation
                </div>
                <div className="space-y-1">
                  {filteredNav.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSearchModalOpen(false);
                          router.push(item.href);
                        }}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-primary)] hover:bg-[#F5EBE0] hover:text-[#243354] dark:hover:bg-[#243354] dark:hover:text-[#D9B68F] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4" />
                          <span>{item.label}</span>
                        </span>
                        <span className="text-[10px] text-[#64748B] dark:text-[#CBD5E1]">Open</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Teammates Online ({filteredMembers.length})
                </div>
                <div className="space-y-1">
                  {filteredMembers.length > 0 ? (
                    filteredMembers.map((member) => (
                      <div
                        key={member.userId}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                            {member.name}
                          </div>
                          <div className="text-[11px] text-[#64748B] dark:text-[#CBD5E1] truncate">
                            {member.email}
                          </div>
                        </div>
                        <PresenceBadge
                          status={member.status}
                          variant="pill"
                          size="sm"
                        />
                      </div>
                    ))
                  ) : (
                    <div className="px-3 py-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
                      No matching teammates found.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OrganizationLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [theme, setTheme] = useState<WorkspaceTheme>("light");

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const saved = getInitialTheme();
      if (saved === "dark") {
        setTheme("dark");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
      root.setAttribute("data-theme", "dark");
    } else {
      root.classList.remove("dark");
      root.setAttribute("data-theme", "light");
    }
  }, [theme]);

  // Clean up dark class when leaving organization portal so superadmin stays light
  useEffect(() => {
    return () => {
      document.documentElement.classList.remove("dark");
      document.documentElement.removeAttribute("data-theme");
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function verifySession() {
      try {
        const [verified, localUser] = await Promise.all([
          getVerifiedSession(),
          getCurrentUser(),
        ]);
        const resolved = verified.user ?? localUser;
        if (!active) return;
        if (!resolved) {
          router.replace("/superadmin/login");
          return;
        }
        setCurrentUser(resolved);
      } catch {
        if (active) {
          router.replace("/superadmin/login");
        }
      }
    }
    void verifySession();
    return () => {
      active = false;
    };
  }, [router]);

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next: WorkspaceTheme = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <WorkspacePresenceProvider user={currentUser}>
      <Suspense
        fallback={
          <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]" />
        }
      >
        <WorkspaceShellInner
          user={currentUser}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        >
          {children}
        </WorkspaceShellInner>
      </Suspense>
    </WorkspacePresenceProvider>
  );
}
