import { NextResponse } from "next/server";
import {
  addBillingPeriod,
  formatInvoiceNumber,
  getOrganizationSeatUsage,
  getSubscriptionBundle,
  requireOrgAdminContext,
} from "@/lib/supabase/billing-server";
import { isMissingTableError, missingTableResponse, UUID_REGEX } from "@/lib/supabase/org-api";
import { BillingCycle, OrganizationInvoice, SubscriptionPlanSlug } from "@/lib/supabase/types";

const VALID_CYCLES: BillingCycle[] = ["monthly", "annual"];
const VALID_SLUGS: SubscriptionPlanSlug[] = ["starter", "growth", "enterprise"];

// POST /api/organization/subscription/change-plan - Org Admin only: upgrade or downgrade plan
export async function POST(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgAdminContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));
    const rawSlug = typeof body.plan_slug === "string" ? body.plan_slug.trim().toLowerCase() : "";
    const rawPlanId = typeof body.plan_id === "string" ? body.plan_id.trim() : "";
    const requestedCycle =
      typeof body.billing_cycle === "string"
        ? (body.billing_cycle.trim().toLowerCase() as BillingCycle)
        : undefined;

    if (requestedCycle && !VALID_CYCLES.includes(requestedCycle)) {
      return NextResponse.json(
        { error: "billing_cycle must be 'monthly' or 'annual'." },
        { status: 400 }
      );
    }

    if (!rawSlug && !rawPlanId) {
      return NextResponse.json(
        { error: "Either plan_slug or plan_id is required." },
        { status: 400 }
      );
    }

    if (rawSlug && !VALID_SLUGS.includes(rawSlug as SubscriptionPlanSlug)) {
      return NextResponse.json(
        { error: "plan_slug must be 'starter', 'growth', or 'enterprise'." },
        { status: 400 }
      );
    }

    const bundle = await getSubscriptionBundle(
      ctx.db,
      ctx.adminClient,
      ctx.organizationId,
      ctx.organization
    );
    if (bundle.errorResponse) return bundle.errorResponse;
    if (!bundle.subscription || !bundle.seatUsage) {
      return NextResponse.json(
        { error: "Unable to resolve active organization subscription." },
        { status: 500 }
      );
    }

    const targetPlan = bundle.plans.find((p) =>
      rawSlug ? p.slug === rawSlug : p.id === rawPlanId
    );
    if (!targetPlan) {
      return NextResponse.json(
        { error: "Selected subscription plan was not found." },
        { status: 404 }
      );
    }

    const currentUsage = bundle.seatUsage;
    const nextCycle: BillingCycle = requestedCycle || bundle.subscription.billing_cycle;

    // Block downgrade if current active + invited members exceed the target plan's seat_limit
    if (currentUsage.used_seats > targetPlan.seat_limit) {
      const excessSeats = currentUsage.used_seats - targetPlan.seat_limit;
      return NextResponse.json(
        {
          error: `Cannot switch to ${targetPlan.name} (${targetPlan.seat_limit} seats) because your organization currently uses ${currentUsage.used_seats} seats (${currentUsage.active_count} active + ${currentUsage.invited_count} invited). Deactivate or remove at least ${excessSeats} account${excessSeats === 1 ? "" : "s"} first.`,
          code: "SEAT_LIMIT_EXCEEDED",
          seatUsage: currentUsage,
          targetPlan,
        },
        { status: 409 }
      );
    }

    const isSamePlanAndCycle =
      bundle.subscription.plan_id === targetPlan.id &&
      bundle.subscription.billing_cycle === nextCycle;

    if (isSamePlanAndCycle) {
      return NextResponse.json(
        {
          success: true,
          message: `Organization is already on the ${targetPlan.name} (${nextCycle}) plan.`,
          subscription: bundle.subscription,
          seatUsage: currentUsage,
          invoices: bundle.invoices,
        },
        { status: 200 }
      );
    }

    const now = new Date();
    const periodEnd = addBillingPeriod(now, nextCycle);
    const writer = ctx.adminClient ?? ctx.db;

    let updatedSub = {
      ...bundle.subscription,
      plan_id: targetPlan.id,
      billing_cycle: nextCycle,
      status: "active" as const,
      seat_limit: targetPlan.seat_limit,
      current_period_start: now.toISOString(),
      current_period_end: periodEnd.toISOString(),
      updated_at: now.toISOString(),
      plan: targetPlan,
    };

    let createdInvoice: OrganizationInvoice | null = null;

    if (UUID_REGEX.test(ctx.organizationId)) {
      const { data: subUpdated, error: updateErr } = await writer
        .from("organization_subscriptions")
        .update({
          plan_id: targetPlan.id,
          billing_cycle: nextCycle,
          status: "active",
          seat_limit: targetPlan.seat_limit,
          current_period_start: now.toISOString(),
          current_period_end: periodEnd.toISOString(),
          updated_at: now.toISOString(),
        })
        .eq("organization_id", ctx.organizationId)
        .select("*")
        .single();

      if (updateErr) {
        if (isMissingTableError(updateErr)) {
          return missingTableResponse("organization_subscriptions");
        }
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }

      if (subUpdated) {
        updatedSub = {
          ...updatedSub,
          ...(subUpdated as Record<string, unknown>),
          plan: targetPlan,
        };
      }

      const amountCents =
        nextCycle === "annual"
          ? targetPlan.annual_price_cents
          : targetPlan.monthly_price_cents;

      const { data: invoiceRow, error: invoiceErr } = await writer
        .from("organization_invoices")
        .insert({
          organization_id: ctx.organizationId,
          subscription_id: updatedSub.id,
          invoice_number: formatInvoiceNumber(now),
          plan_name: targetPlan.name,
          billing_cycle: nextCycle,
          amount_cents: amountCents,
          currency: "USD",
          status: "paid",
          period_start: now.toISOString(),
          period_end: periodEnd.toISOString(),
          issued_at: now.toISOString(),
          paid_at: now.toISOString(),
          billing_email: updatedSub.billing_email,
          billing_address: updatedSub.billing_address,
          tax_id: updatedSub.tax_id,
        })
        .select("*")
        .maybeSingle();

      if (invoiceErr && !isMissingTableError(invoiceErr)) {
        console.warn("[API POST change-plan] Invoice creation warning:", invoiceErr.message);
      } else if (invoiceRow) {
        createdInvoice = invoiceRow as OrganizationInvoice;
      }
    }

    const updatedUsage = await getOrganizationSeatUsage(
      writer,
      ctx.organizationId,
      targetPlan.seat_limit
    );

    const updatedInvoices = createdInvoice
      ? [createdInvoice, ...bundle.invoices]
      : bundle.invoices;

    return NextResponse.json(
      {
        success: true,
        message: `Subscription updated to ${targetPlan.name} (${nextCycle === "annual" ? "Annual" : "Monthly"}).`,
        subscription: updatedSub,
        seatUsage: updatedUsage,
        invoice: createdInvoice,
        invoices: updatedInvoices,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to change subscription plan.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
