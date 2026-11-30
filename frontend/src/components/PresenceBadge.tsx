"use client";

import { PresenceStatus } from "@/lib/supabase/types";

export const PRESENCE_STATUS_CONFIG: Record<
  PresenceStatus,
  {
    label: string;
    colorHex: string;
    dotClass: string;
    pillClass: string;
  }
> = {
  available: {
    label: "Available",
    colorHex: "#22C55E",
    dotClass: "bg-[#22C55E]",
    pillClass:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70",
  },
  busy: {
    label: "Busy",
    colorHex: "#EF4444",
    dotClass: "bg-[#EF4444]",
    pillClass:
      "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/70",
  },
  in_meeting: {
    label: "In a Meeting",
    colorHex: "#A855F7",
    dotClass: "bg-[#A855F7]",
    pillClass:
      "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/70",
  },
  offline: {
    label: "Offline",
    colorHex: "#94A3B8",
    dotClass: "bg-[#94A3B8]",
    pillClass:
      "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] dark:bg-[#243354] dark:text-[#CBD5E1] dark:border-[#334155]",
  },
};

interface PresenceBadgeProps {
  status: PresenceStatus;
  variant?: "dot" | "pill";
  size?: "sm" | "md";
  className?: string;
}

export function PresenceBadge({
  status,
  variant = "pill",
  size = "md",
  className = "",
}: PresenceBadgeProps) {
  const meta = PRESENCE_STATUS_CONFIG[status] ?? PRESENCE_STATUS_CONFIG.offline;

  if (variant === "dot") {
    return (
      <span
        title={meta.label}
        aria-label={meta.label}
        className={`inline-block w-[10px] h-[10px] rounded-full ring-2 ring-[var(--bg-surface)] ${meta.dotClass} ${className}`}
      />
    );
  }

  const paddingClass =
    size === "sm" ? "px-2 py-0.5 text-[11px] gap-1.5" : "px-2.5 py-1 text-xs gap-2";

  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold leading-none whitespace-nowrap ${paddingClass} ${meta.pillClass} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`w-2 h-2 rounded-full flex-shrink-0 ${meta.dotClass}`}
      />
      <span>{meta.label}</span>
    </span>
  );
}
