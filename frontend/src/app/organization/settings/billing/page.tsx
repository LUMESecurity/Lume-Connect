"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PlanComparisonModal } from "@/components/PlanComparisonModal";
import {
  BillingCycle,
  Organization,
  OrganizationInvoice,
  OrganizationSubscription,
  SeatUsageSummary,
  SubscriptionPlan,
  SubscriptionStatus,
} from "@/lib/supabase/types";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Receipt,
  Shield,
  Users,
} from "lucide-react";

const STATUS_BADGE_MAP: Record<
  SubscriptionStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  active: {
    label: "Active",
    badgeClass:
      "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70",
    dotClass: "bg-emerald-500",
  },
  trialing: {
    label: "Trialing",
    badgeClass:
      "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/70",
    dotClass: "bg-blue-500",
  },
  past_due: {
    label: "Past Due",
    badgeClass:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70",
    dotClass: "bg-amber-500",
  },
  canceled: {
    label: "Canceled",
    badgeClass:
      "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800/70",
    dotClass: "bg-red-500",
  },
};

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatMoney(cents: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
  }).format(cents / 100);
}

export default function OrganizationBillingPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [organization, setOrganization] = useState<Organization | null>(null);
  const [subscription, setSubscription] =
    useState<OrganizationSubscription | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [invoices, setInvoices] = useState<OrganizationInvoice[]>([]);
  const [seatUsage, setSeatUsage] = useState<SeatUsageSummary>({
    active_count: 0,
    invited_count: 0,
    deactivated_count: 0,
    used_seats: 0,
    seat_limit: 10,
    available_seats: 10,
    is_limit_reached: false,
  });

  // Plan comparison modal state
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [changingPlanSlug, setChangingPlanSlug] = useState<string | null>(null);
  const [planModalError, setPlanModalError] = useState<string | null>(null);

  // Billing info form state
  const [billingEmail, setBillingEmail] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [taxId, setTaxId] = useState("");
  const [savingBilling, setSavingBilling] = useState(false);

  // Invoice PDF download state
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadSubscription() {
      try {
        const res = await fetch("/api/organization/subscription", {
          cache: "no-store",
        });
        if (!active) return;
        setErrorMsg(null);

        if (res.status === 401) {
          router.replace("/superadmin/login");
          return;
        }

        if (res.status === 403) {
          setAuthorized(false);
          setLoading(false);
          return;
        }

        const json = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.status === 503 && json.tableMissing) {
          setAuthorized(true);
          setTableMissing(true);
          setLoading(false);
          return;
        }

        if (!res.ok) {
          throw new Error(json.error || "Failed to load subscription and billing details.");
        }

        setAuthorized(true);
        setTableMissing(false);
        setOrganization(json.organization || null);
        setSubscription(json.subscription || null);
        setPlans(Array.isArray(json.plans) ? json.plans : []);
        setInvoices(Array.isArray(json.invoices) ? json.invoices : []);
        if (json.seatUsage) {
          setSeatUsage(json.seatUsage);
        }
        if (json.subscription) {
          setBillingEmail(json.subscription.billing_email || "");
          setBillingAddress(json.subscription.billing_address || "");
          setTaxId(json.subscription.tax_id || "");
        }
      } catch (err: unknown) {
        if (!active) return;
        const msg =
          err instanceof Error ? err.message : "Failed to load billing portal.";
        setErrorMsg(msg);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadSubscription();
    return () => {
      active = false;
    };
  }, [router]);

  const handlePlanChange = async (plan: SubscriptionPlan, cycle: BillingCycle) => {
    setPlanModalError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
    setChangingPlanSlug(plan.slug);

    try {
      const res = await fetch("/api/organization/subscription/change-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan_slug: plan.slug,
          billing_cycle: cycle,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Failed to change subscription plan.");
      }

      if (json.subscription) setSubscription(json.subscription);
      if (json.seatUsage) setSeatUsage(json.seatUsage);
      if (Array.isArray(json.invoices)) setInvoices(json.invoices);

      setPlanModalOpen(false);
      setSuccessMsg(
        json.message || `Subscription updated to ${plan.name} (${cycle}).`
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Unable to update subscription plan.";
      setPlanModalError(msg);
    } finally {
      setChangingPlanSlug(null);
    }
  };

  const handleSaveBillingInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingBilling(true);

    try {
      const res = await fetch("/api/organization/billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billing_email: billingEmail,
          billing_address: billingAddress,
          tax_id: taxId,
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || "Failed to update billing information.");
      }

      if (json.subscription) {
        setSubscription(json.subscription);
      }
      setSuccessMsg("Billing email, address, and tax ID updated successfully.");
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to save billing details.";
      setErrorMsg(msg);
    } finally {
      setSavingBilling(false);
    }
  };

  const handleDownloadPdf = async (invoice: OrganizationInvoice) => {
    setErrorMsg(null);
    setDownloadingInvoiceId(invoice.id);
    try {
      const res = await fetch(
        `/api/organization/billing/invoices/${encodeURIComponent(invoice.id)}/pdf`
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Failed to download invoice PDF.");
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${invoice.invoice_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Failed to download invoice PDF.";
      setErrorMsg(msg);
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-[#64748B] dark:text-[#CBD5E1] text-sm">
          <Loader2 className="w-8 h-8 animate-spin text-[#243354] dark:text-[#D9B68F]" />
          <span>Loading subscription &amp; billing...</span>
        </div>
      </div>
    );
  }

  // Strictly block manager / member from viewing billing UI
  if (!authorized) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-8 text-center space-y-4 shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400 flex items-center justify-center mx-auto border border-red-100 dark:border-red-900/60">
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
            Access Denied (403)
          </h1>
          <p className="text-sm text-[#64748B] dark:text-[#CBD5E1] leading-relaxed">
            Subscription &amp; Billing controls are restricted strictly to Organization
            Administrators. Contact your organization admin for plan or seat updates.
          </p>
          <div className="pt-2">
            <Link
              href="/organization/dashboard"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#243354] text-white hover:bg-[#1A253D] dark:bg-[#D9B68F] dark:text-[#0F172A] transition-colors"
            >
              Return to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const currentPlan = subscription?.plan;
  const planName = currentPlan?.name || "Starter";
  const statusMeta =
    STATUS_BADGE_MAP[subscription?.status || "active"] || STATUS_BADGE_MAP.active;
  const seatPercent =
    seatUsage.seat_limit > 0
      ? Math.min(100, Math.round((seatUsage.used_seats / seatUsage.seat_limit) * 100))
      : 0;
  const seatBarColor =
    seatPercent >= 100
      ? "bg-red-500"
      : seatPercent >= 80
      ? "bg-amber-500"
      : "bg-emerald-500";
  const currentPriceCents = currentPlan
    ? subscription?.billing_cycle === "annual"
      ? currentPlan.annual_price_cents
      : currentPlan.monthly_price_cents
    : 2900;

  return (
    <div className="space-y-6 font-sans">
      {/* Feedback Banners */}
      {successMsg && (
        <div
          role="status"
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800/70 dark:text-emerald-200 text-xs sm:text-sm flex items-center gap-3 shadow-xs"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
          <span className="font-medium">{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 dark:bg-red-950/50 dark:border-red-900/60 dark:text-red-200 text-xs sm:text-sm flex items-center gap-3 shadow-xs"
        >
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0" />
          <span className="font-medium">{errorMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/organization/settings"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--bg-canvas)] text-[#475569] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Workspace Settings</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#F5EBE0] text-[#243354] border border-[#D9B68F]/50 dark:bg-[#243354] dark:text-[#D9B68F]">
              <Shield className="w-3.5 h-3.5" />
              <span>Org Admin Billing</span>
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight">
            Subscription &amp; Billing
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] dark:text-[#CBD5E1]">
            {organization?.name ? `${organization.name} — ` : ""}
            Manage your licensed seats, plan tier, billing profile, and downloadable invoices.
          </p>
        </div>

        <button
          type="button"
          disabled={tableMissing || plans.length === 0}
          onClick={() => {
            setPlanModalError(null);
            setPlanModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#243354] text-white hover:bg-[#1A253D] dark:bg-[#D9B68F] dark:text-[#0F172A] dark:hover:bg-[#C59B6D] shadow-xs transition-colors self-start lg:self-auto cursor-pointer disabled:opacity-50"
        >
          <CreditCard className="w-4 h-4" />
          <span>Upgrade / Downgrade Plan</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {tableMissing && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700/60 p-6 space-y-2"
        >
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>Billing Tables Not Initialized</span>
          </div>
          <p className="text-xs text-amber-800/90 dark:text-amber-200/90 leading-relaxed">
            The <code className="font-mono font-semibold">subscription_plans</code>,{" "}
            <code className="font-mono font-semibold">organization_subscriptions</code>, and{" "}
            <code className="font-mono font-semibold">organization_invoices</code> tables are
            not present in Supabase yet. Run the latest{" "}
            <code className="font-mono font-semibold">supabase/schema.sql</code> in your
            Supabase SQL Editor, then refresh this page.
          </p>
        </div>
      )}

      {/* Seat Limit Reached Alert */}
      {!tableMissing && seatUsage.is_limit_reached && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900/60 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-red-800 dark:text-red-200">
                Seat Limit Reached ({seatUsage.used_seats} / {seatUsage.seat_limit} seats used)
              </h2>
              <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">
                New employee invitations are paused until you upgrade your plan or deactivate
                unused accounts.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Link
              href="/organization/settings"
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white text-red-700 border border-red-200 hover:bg-red-100/60 dark:bg-red-950 dark:text-red-200 dark:border-red-800"
            >
              Manage Members
            </Link>
            <button
              type="button"
              onClick={() => {
                setPlanModalError(null);
                setPlanModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-xl text-xs font-bold bg-red-600 text-white hover:bg-red-700 cursor-pointer"
            >
              Upgrade Plan
            </button>
          </div>
        </div>
      )}

      {/* Row 1: Current Plan & Seat Usage Cards */}
      {!tableMissing && subscription && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Current Plan Card */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs flex flex-col justify-between space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                    Current Plan
                  </span>
                  <h2 className="text-xl font-extrabold text-[var(--text-primary)]">
                    {planName} Plan
                  </h2>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${statusMeta.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                <span>{statusMeta.label}</span>
              </span>
            </div>

            {currentPlan?.description && (
              <p className="text-xs text-[#64748B] dark:text-[#CBD5E1] leading-relaxed">
                {currentPlan.description}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Billing Cycle
                </span>
                <div className="text-sm font-extrabold text-[var(--text-primary)] capitalize mt-0.5">
                  {subscription.billing_cycle}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Rate
                </span>
                <div className="text-sm font-extrabold text-[var(--text-primary)] mt-0.5">
                  {formatMoney(currentPriceCents)}
                  <span className="text-xs font-medium text-[#64748B] dark:text-[#CBD5E1]">
                    /{subscription.billing_cycle === "annual" ? "yr" : "mo"}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1] flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  Renewal Date
                </span>
                <div className="text-sm font-extrabold text-[var(--text-primary)] mt-0.5">
                  {formatDate(subscription.current_period_end)}
                </div>
              </div>
            </div>
          </div>

          {/* Seat Usage Card */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] p-6 shadow-2xs flex flex-col justify-between space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                    Licensed Seats
                  </span>
                  <h2 className="text-xl font-extrabold text-[var(--text-primary)]">
                    {seatUsage.used_seats} / {seatUsage.seat_limit} Seats Used
                  </h2>
                </div>
              </div>

              <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-primary)]">
                {seatUsage.available_seats} available
              </span>
            </div>

            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#475569] dark:text-[#CBD5E1]">
                  Active + Invited Occupancy
                </span>
                <span className="font-bold text-[var(--text-primary)]">
                  {seatPercent}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={seatUsage.used_seats}
                aria-valuemin={0}
                aria-valuemax={seatUsage.seat_limit}
                aria-label="Seat usage"
                className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${seatBarColor}`}
                  style={{ width: `${seatPercent}%` }}
                />
              </div>
            </div>

            {/* Breakdown */}
            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Active
                </span>
                <div className="text-base font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {seatUsage.active_count}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Invited
                </span>
                <div className="text-base font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">
                  {seatUsage.invited_count}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#CBD5E1]">
                  Deactivated
                </span>
                <div className="text-base font-extrabold text-[#64748B] dark:text-[#CBD5E1] mt-0.5">
                  {seatUsage.deactivated_count}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Row 2: Billing Information & Invoice History */}
      {!tableMissing && subscription && (
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
          {/* Billing Info Form */}
          <div className="xl:col-span-2 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-2xs overflow-hidden">
            <div className="p-6 border-b border-[var(--border-subtle)] flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
                <Receipt className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  Billing Information
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                  Appears on future invoices and receipts.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveBillingInfo} className="p-6 space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="billing-email"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#CBD5E1]"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Billing Email</span>
                </label>
                <input
                  id="billing-email"
                  type="email"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                  placeholder="billing@company.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-hidden focus:border-[#243354] dark:focus:border-[#D9B68F]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="billing-address"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#CBD5E1]"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Billing Address</span>
                </label>
                <textarea
                  id="billing-address"
                  rows={3}
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                  placeholder="123 Market St, Suite 400, San Francisco, CA 94105"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-hidden focus:border-[#243354] dark:focus:border-[#D9B68F]"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="billing-tax-id"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#CBD5E1]"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Tax ID / VAT / GSTIN</span>
                </label>
                <input
                  id="billing-tax-id"
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  placeholder="e.g. US-EIN-94-1234567"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] focus:outline-hidden focus:border-[#243354] dark:focus:border-[#D9B68F]"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={savingBilling}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-[#243354] text-white hover:bg-[#1A253D] dark:bg-[#D9B68F] dark:text-[#0F172A] dark:hover:bg-[#C59B6D] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {savingBilling ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving Billing Info...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Save Billing Information</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Invoice History */}
          <div className="xl:col-span-3 bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-subtle)] shadow-2xs overflow-hidden flex flex-col">
            <div className="p-6 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#F5EBE0] text-[#243354] dark:bg-[#243354] dark:text-[#D9B68F] flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Invoice History ({invoices.length})
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#CBD5E1]">
                    Download official PDF receipts for past and current billing cycles.
                  </p>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] text-[#64748B] dark:text-[#CBD5E1] uppercase tracking-wider font-bold">
                    <th className="py-3 px-5">Invoice</th>
                    <th className="py-3 px-4">Plan &amp; Period</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {invoices.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="py-10 text-center text-[#64748B] dark:text-[#CBD5E1]"
                      >
                        No invoices generated yet.
                      </td>
                    </tr>
                  ) : (
                    invoices.map((inv) => {
                      const isDownloading = downloadingInvoiceId === inv.id;
                      return (
                        <tr
                          key={inv.id}
                          className="hover:bg-[var(--bg-canvas)]/70 transition-colors"
                        >
                          <td className="py-3.5 px-5">
                            <div className="font-bold text-[var(--text-primary)] font-mono">
                              {inv.invoice_number}
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-[#CBD5E1]">
                              Issued {formatDate(inv.issued_at)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-[var(--text-primary)]">
                              {inv.plan_name} (
                              {inv.billing_cycle === "annual" ? "Annual" : "Monthly"})
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-[#CBD5E1]">
                              {formatDate(inv.period_start)} – {formatDate(inv.period_end)}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-bold text-[var(--text-primary)]">
                            {formatMoney(inv.amount_cents, inv.currency)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide border ${
                                inv.status === "paid"
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70"
                                  : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70"
                              }`}
                            >
                              {inv.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <button
                              type="button"
                              disabled={isDownloading}
                              onClick={() => void handleDownloadPdf(inv)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[#243354] dark:hover:border-[#D9B68F] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isDownloading ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span>PDF</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Upgrade / Downgrade Modal */}
      {planModalOpen && (
        <PlanComparisonModal
          isOpen={planModalOpen}
          onClose={() => setPlanModalOpen(false)}
          plans={plans}
          currentPlanSlug={currentPlan?.slug}
          currentBillingCycle={subscription?.billing_cycle || "monthly"}
          seatUsage={seatUsage}
          onSelectPlan={handlePlanChange}
          submittingPlanSlug={changingPlanSlug}
          errorMessage={planModalError}
        />
      )}
    </div>
  );
}
