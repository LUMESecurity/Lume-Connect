"use client";

import { useEffect, useState } from "react";
import {
  BillingCycle,
  SeatUsageSummary,
  SubscriptionPlan,
  SubscriptionPlanSlug,
} from "@/lib/supabase/types";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Crown,
  Loader2,
  Sparkles,
  Users,
  X,
} from "lucide-react";

interface PlanComparisonModalProps {
  isOpen: boolean;
  onClose: () => void;
  plans: SubscriptionPlan[];
  currentPlanSlug?: SubscriptionPlanSlug;
  currentBillingCycle: BillingCycle;
  seatUsage: SeatUsageSummary;
  onSelectPlan: (plan: SubscriptionPlan, cycle: BillingCycle) => Promise<void>;
  submittingPlanSlug?: string | null;
  errorMessage?: string | null;
}

function formatUsd(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PlanComparisonModal({
  isOpen,
  onClose,
  plans,
  currentPlanSlug,
  currentBillingCycle,
  seatUsage,
  onSelectPlan,
  submittingPlanSlug = null,
  errorMessage = null,
}: PlanComparisonModalProps) {
  const [selectedCycle, setSelectedCycle] = useState<BillingCycle>(currentBillingCycle);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submittingPlanSlug) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, submittingPlanSlug]);

  if (!isOpen) return null;

  const currentPlan = plans.find((p) => p.slug === currentPlanSlug);
  const currentSortOrder = currentPlan?.sort_order ?? 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plan-comparison-modal-title"
      onClick={() => {
        if (!submittingPlanSlug) onClose();
      }}
    >
      <div
        className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] max-w-5xl w-full shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-6 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/50 dark:bg-[#243354] dark:text-[#D9B68F]">
              <Sparkles className="w-3 h-3" />
              <span>Compare Plans &amp; Seat Limits</span>
            </div>
            <h2
              id="plan-comparison-modal-title"
              className="text-xl font-extrabold text-[var(--text-primary)] tracking-tight"
            >
              Upgrade or Downgrade Your Plan
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
              Currently using{" "}
              <span className="font-bold text-[var(--text-primary)]">
                {seatUsage.used_seats} of {seatUsage.seat_limit}
              </span>{" "}
              licensed seats ({seatUsage.active_count} active, {seatUsage.invited_count} invited).
            </p>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-center">
            {/* Billing Cycle Switcher */}
            <div
              role="group"
              aria-label="Billing cycle"
              className="inline-flex items-center p-1 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
            >
              <button
                type="button"
                disabled={Boolean(submittingPlanSlug)}
                onClick={() => setSelectedCycle("monthly")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  selectedCycle === "monthly"
                    ? "bg-[#243354] text-white dark:bg-[#D9B68F] dark:text-[#0F172A] shadow-2xs"
                    : "text-[#64748B] hover:text-[var(--text-primary)] dark:text-[#CBD5E1]"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                disabled={Boolean(submittingPlanSlug)}
                onClick={() => setSelectedCycle("annual")}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                  selectedCycle === "annual"
                    ? "bg-[#243354] text-white dark:bg-[#D9B68F] dark:text-[#0F172A] shadow-2xs"
                    : "text-[#64748B] hover:text-[var(--text-primary)] dark:text-[#CBD5E1]"
                }`}
              >
                <span>Annual</span>
                <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-extrabold">
                  2 mos free
                </span>
              </button>
            </div>

            <button
              type="button"
              disabled={Boolean(submittingPlanSlug)}
              onClick={onClose}
              aria-label="Close plan comparison modal"
              className="p-2 rounded-xl text-[#64748B] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] border border-transparent hover:border-[var(--border-subtle)] cursor-pointer disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {errorMessage && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-900/60 dark:text-red-200 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{errorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {plans.map((plan) => {
              const isCurrentExact =
                plan.slug === currentPlanSlug && selectedCycle === currentBillingCycle;
              const isSameTierDifferentCycle =
                plan.slug === currentPlanSlug && selectedCycle !== currentBillingCycle;
              const isDowngrade = plan.sort_order < currentSortOrder;
              const isUpgrade = plan.sort_order > currentSortOrder;
              const exceedsSeatLimit = seatUsage.used_seats > plan.seat_limit;
              const excessSeats = Math.max(0, seatUsage.used_seats - plan.seat_limit);
              const isSubmitting = submittingPlanSlug === plan.slug;
              const priceCents =
                selectedCycle === "annual"
                  ? plan.annual_price_cents
                  : plan.monthly_price_cents;
              const perMonthWhenAnnual = Math.round(plan.annual_price_cents / 12);
              const isFeatured = plan.slug === "growth";

              return (
                <div
                  key={plan.id}
                  className={`relative rounded-2xl border p-5 flex flex-col justify-between transition-all ${
                    isCurrentExact
                      ? "border-[#243354] dark:border-[#D9B68F] bg-[#F5EBE0]/35 dark:bg-[#243354]/40 ring-1 ring-[#243354]/20 dark:ring-[#D9B68F]/30"
                      : isFeatured
                      ? "border-[#D9B68F] bg-[var(--bg-canvas)] shadow-sm"
                      : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  }`}
                >
                  <div className="space-y-4">
                    {/* Plan Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                            {plan.name}
                          </h3>
                          {plan.slug === "enterprise" && (
                            <Crown className="w-4 h-4 text-[#D9B68F]" />
                          )}
                        </div>
                        {plan.description && (
                          <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] mt-1 leading-relaxed">
                            {plan.description}
                          </p>
                        )}
                      </div>

                      {isCurrentExact ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#243354] text-white dark:bg-[#D9B68F] dark:text-[#0F172A] flex-shrink-0">
                          Current
                        </span>
                      ) : isFeatured ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/60 flex-shrink-0">
                          Popular
                        </span>
                      ) : null}
                    </div>

                    {/* Price */}
                    <div className="pt-1">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-3xl font-extrabold text-[var(--text-primary)]">
                          {formatUsd(priceCents)}
                        </span>
                        <span className="text-xs font-semibold text-[#64748B] dark:text-[#CBD5E1]">
                          / {selectedCycle === "annual" ? "year" : "month"}
                        </span>
                      </div>
                      {selectedCycle === "annual" && (
                        <p className="text-[11px] text-[#64748B] dark:text-[#CBD5E1] mt-0.5">
                          Equivalent to {formatUsd(perMonthWhenAnnual)}/mo billed annually
                        </p>
                      )}
                    </div>

                    {/* Seat Cap Pill */}
                    <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-bold text-[var(--text-primary)]">
                      <Users className="w-3.5 h-3.5 text-[#243354] dark:text-[#D9B68F]" />
                      <span>Up to {plan.seat_limit} seats</span>
                    </div>

                    {/* Features */}
                    <ul className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
                      {plan.features.map((feat) => (
                        <li
                          key={feat}
                          className="flex items-start gap-2 text-xs text-[#475569] dark:text-[#CBD5E1]"
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Action Footer */}
                  <div className="pt-5 mt-5 border-t border-[var(--border-subtle)] space-y-2.5">
                    {exceedsSeatLimit && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/50 dark:border-amber-800/60 dark:text-amber-200 text-[11px] flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <span>
                          Blocked: {seatUsage.used_seats} active + invited seats exceed this plan&apos;s{" "}
                          {plan.seat_limit}-seat limit. Deactivate {excessSeats} member
                          {excessSeats === 1 ? "" : "s"} first.
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={
                        isCurrentExact ||
                        exceedsSeatLimit ||
                        Boolean(submittingPlanSlug)
                      }
                      onClick={() => void onSelectPlan(plan, selectedCycle)}
                      className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer disabled:cursor-not-allowed ${
                        isCurrentExact
                          ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          : exceedsSeatLimit
                          ? "bg-slate-100 text-slate-400 border border-[var(--border-subtle)] dark:bg-slate-800/60 dark:text-slate-500"
                          : isUpgrade
                          ? "bg-[#243354] text-white hover:bg-[#1A253D] dark:bg-[#D9B68F] dark:text-[#0F172A] dark:hover:bg-[#C59B6D] shadow-xs"
                          : "bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:border-[#243354] dark:hover:border-[#D9B68F]"
                      }`}
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Updating Plan...</span>
                        </>
                      ) : isCurrentExact ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Current Plan</span>
                        </>
                      ) : isSameTierDifferentCycle ? (
                        <span>
                          Switch to {selectedCycle === "annual" ? "Annual" : "Monthly"}
                        </span>
                      ) : isUpgrade ? (
                        <>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span>Upgrade to {plan.name}</span>
                        </>
                      ) : isDowngrade ? (
                        <>
                          <ArrowDownRight className="w-3.5 h-3.5" />
                          <span>Downgrade to {plan.name}</span>
                        </>
                      ) : (
                        <span>Select {plan.name}</span>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
