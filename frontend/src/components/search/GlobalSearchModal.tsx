"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { WORKSPACE_NAV_ITEMS } from "@/components/WorkspaceSidebar";
import {
  GlobalSearchCategory,
  GlobalSearchResult,
  GlobalSearchResultType,
} from "@/lib/supabase/types";
import {
  ArrowRight,
  Calendar,
  CheckSquare,
  FileText,
  FolderKanban,
  Hash,
  Loader2,
  MessageSquare,
  Search,
  User,
  X,
} from "lucide-react";

const CATEGORY_TABS: { id: GlobalSearchCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "messages", label: "Messages" },
  { id: "people", label: "People" },
  { id: "teams", label: "Teams" },
  { id: "channels", label: "Channels" },
  { id: "files", label: "Files" },
  { id: "tasks", label: "Tasks" },
  { id: "meetings", label: "Meetings" },
];

const TYPE_META: Record<
  GlobalSearchResultType,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
  }
> = {
  messages: {
    label: "Messages",
    icon: MessageSquare,
    badgeClass:
      "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300",
  },
  people: {
    label: "People",
    icon: User,
    badgeClass:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
  teams: {
    label: "Teams",
    icon: FolderKanban,
    badgeClass:
      "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]",
  },
  channels: {
    label: "Channels",
    icon: Hash,
    badgeClass:
      "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]",
  },
  files: {
    label: "Files",
    icon: FileText,
    badgeClass:
      "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  },
  tasks: {
    label: "Tasks",
    icon: CheckSquare,
    badgeClass:
      "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  },
  meetings: {
    label: "Meetings",
    icon: Calendar,
    badgeClass:
      "bg-purple-50 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300",
  },
};

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({
  text,
  query,
}: {
  text: string;
  query: string;
}) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const regex = new RegExp(`(${escapeRegExp(q)})`, "gi");
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark
            key={idx}
            className="bg-[#D9B68F]/45 text-[#243354] dark:bg-[#D9B68F]/35 dark:text-[#F8FAFC] rounded px-0.5 font-bold"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
}

const EMPTY_COUNTS: Record<GlobalSearchCategory, number> = {
  all: 0,
  messages: 0,
  people: 0,
  teams: 0,
  channels: 0,
  files: 0,
  tasks: 0,
  meetings: 0,
};

export function GlobalSearchModal({ open, onClose }: GlobalSearchModalProps) {
  if (!open) return null;
  return <GlobalSearchModalContent onClose={onClose} />;
}

function GlobalSearchModalContent({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<GlobalSearchCategory>("all");
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [counts, setCounts] =
    useState<Record<GlobalSearchCategory, number>>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  // Autofocus when modal mounts
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Debounced search fetch (min 2 chars)
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/organization/search?q=${encodeURIComponent(
            trimmed
          )}&type=${encodeURIComponent(category)}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setErrorMsg(json?.error || "Search failed. Please try again.");
          setResults([]);
          return;
        }
        setResults((json.results as GlobalSearchResult[]) || []);
        if (json.counts) {
          setCounts(json.counts);
        }
        setActiveIndex(0);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setErrorMsg("Unable to complete workspace search.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, category]);

  const quickNavItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return WORKSPACE_NAV_ITEMS.filter(
      (item) => !q || item.label.toLowerCase().includes(q)
    );
  }, [query]);

  const isQueryActive = query.trim().length >= 2;
  const visibleResults = isQueryActive ? results : [];
  const visibleCounts = isQueryActive ? counts : EMPTY_COUNTS;
  const visibleCount = isQueryActive
    ? visibleResults.length
    : quickNavItems.length;

  useEffect(() => {
    const node = itemRefs.current[activeIndex];
    if (node) {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  const navigateTo = (href: string) => {
    onClose();
    router.push(href);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (visibleCount === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % visibleCount);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + visibleCount) % visibleCount);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isQueryActive) {
        const chosen = visibleResults[activeIndex];
        if (chosen) navigateTo(chosen.href);
      } else {
        const chosen = quickNavItems[activeIndex];
        if (chosen) navigateTo(chosen.href);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-20 px-4 bg-slate-950/55 backdrop-blur-xs font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Global workspace search"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Row */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)]">
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[#243354] dark:text-[#D9B68F] flex-shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-[#243354] dark:text-[#D9B68F] flex-shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              const next = e.target.value;
              setQuery(next);
              if (next.trim().length < 2) {
                setResults([]);
                setCounts(EMPTY_COUNTS);
                setLoading(false);
                setErrorMsg(null);
                setActiveIndex(0);
              }
            }}
            placeholder="Search messages, people, teams, channels, files, tasks, meetings..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setResults([]);
                setCounts(EMPTY_COUNTS);
                setLoading(false);
                setErrorMsg(null);
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              className="px-2 py-1 rounded-lg text-[11px] font-semibold text-[#64748B] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:text-[#F8FAFC] cursor-pointer"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center gap-1.5 overflow-x-auto">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            const count = visibleCounts[tab.id] || 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setCategory(tab.id);
                  setActiveIndex(0);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? "bg-[#243354] text-[#D9B68F] dark:bg-[#D9B68F] dark:text-[#0F172A]"
                    : "text-[#475569] hover:bg-[#F5EBE0]/60 hover:text-[#243354] dark:text-[#CBD5E1] dark:hover:bg-[#243354]/60"
                }`}
              >
                <span>{tab.label}</span>
                {isQueryActive && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      active
                        ? "bg-white/15 text-current dark:bg-black/15"
                        : "bg-[var(--bg-surface)] text-[#64748B] dark:text-[#CBD5E1] border border-[var(--border-subtle)]"
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Results Body */}
        <div className="p-3 overflow-y-auto flex-1 space-y-3">
          {errorMsg && (
            <div className="px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/70 dark:text-amber-200 text-xs">
              {errorMsg}
            </div>
          )}

          {!isQueryActive ? (
            <div className="space-y-3">
              <div className="px-2 py-1 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                Type at least 2 characters to search across your entire
                organization workspace.
              </div>

              <div>
                <div className="px-2 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Workspace Navigation
                </div>
                <div className="space-y-1">
                  {quickNavItems.map((item, idx) => {
                    const Icon = item.icon;
                    const selected = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => navigateTo(item.href)}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                          selected
                            ? "bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F]"
                            : "text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4" />
                          <span>{item.label}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] opacity-75">
                          Open
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : loading && visibleResults.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[#64748B] dark:text-[#CBD5E1]">
              <Loader2 className="w-5 h-5 animate-spin text-[#243354] dark:text-[#D9B68F]" />
              <span>Searching workspace...</span>
            </div>
          ) : visibleResults.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center px-4">
              <div className="w-10 h-10 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-center mb-3 text-[#64748B] dark:text-[#94A3B8]">
                <Search className="w-4 h-4" />
              </div>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                No matches found
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-1">
                No {category === "all" ? "workspace items" : category} matched
                &ldquo;{query.trim()}&rdquo;.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {visibleResults.map((item, idx) => {
                const meta = TYPE_META[item.type];
                const Icon = meta.icon;
                const selected = idx === activeIndex;
                return (
                  <button
                    key={`${item.type}-${item.id}`}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigateTo(item.href)}
                    className={`w-full flex items-start gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer border ${
                      selected
                        ? "bg-[#F5EBE0] border-[#D9B68F]/60 text-[#243354] dark:bg-[#243354] dark:border-[#D9B68F]/40 dark:text-[#F8FAFC]"
                        : "border-transparent hover:bg-[var(--bg-canvas)] text-[var(--text-primary)]"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5 ${meta.badgeClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold truncate">
                          <HighlightedText
                            text={item.title}
                            query={query}
                          />
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[#64748B] dark:text-[#CBD5E1] flex-shrink-0 capitalize">
                          {item.badge || meta.label}
                        </span>
                      </div>

                      {item.subtitle && (
                        <div className="text-[11px] text-[#64748B] dark:text-[#CBD5E1] truncate mt-0.5">
                          <HighlightedText
                            text={item.subtitle}
                            query={query}
                          />
                        </div>
                      )}

                      {item.snippet && (
                        <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] line-clamp-1 mt-0.5">
                          <HighlightedText
                            text={item.snippet}
                            query={query}
                          />
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Keyboard Hints */}
        <div className="px-4 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-between text-[11px] text-[#64748B] dark:text-[#94A3B8]">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
                &uarr;&darr;
              </kbd>{" "}
              Navigate
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
                Enter
              </kbd>{" "}
              Open
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono text-[10px]">
                Esc
              </kbd>{" "}
              Close
            </span>
          </div>
          <span className="hidden sm:inline">Scoped to your organization</span>
        </div>
      </div>
    </div>
  );
}
