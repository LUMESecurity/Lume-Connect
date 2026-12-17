import { NextResponse } from "next/server";
import {
  getSubscriptionBundle,
  requireOrgAdminContext,
} from "@/lib/supabase/billing-server";
import { isMissingTableError, missingTableResponse, UUID_REGEX } from "@/lib/supabase/org-api";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/organization/billing - Org Admin only: fetch billing details & invoices
export async function GET(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgAdminContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const bundle = await getSubscriptionBundle(
      ctx.db,
      ctx.adminClient,
      ctx.organizationId,
      ctx.organization
    );
    if (bundle.errorResponse) return bundle.errorResponse;

    return NextResponse.json(
      {
        success: true,
        billing: {
          billing_email: bundle.subscription?.billing_email ?? null,
          billing_address: bundle.subscription?.billing_address ?? null,
          tax_id: bundle.subscription?.tax_id ?? null,
        },
        invoices: bundle.invoices,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to load billing details.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

// PATCH /api/organization/billing - Org Admin only: update billing email, address, and tax ID
export async function PATCH(request: Request) {
  try {
    const { ctx, errorResponse } = await requireOrgAdminContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const body = await request.json().catch(() => ({}));

    let billingEmail: string | null | undefined;
    let billingAddress: string | null | undefined;
    let taxId: string | null | undefined;

    if (body.billing_email !== undefined) {
      const trimmed = typeof body.billing_email === "string" ? body.billing_email.trim().toLowerCase() : "";
      if (trimmed && !EMAIL_REGEX.test(trimmed)) {
        return NextResponse.json(
          { error: "Please enter a valid billing email address." },
          { status: 400 }
        );
      }
      billingEmail = trimmed || null;
    }

    if (body.billing_address !== undefined) {
      const trimmed = typeof body.billing_address === "string" ? body.billing_address.trim() : "";
      if (trimmed.length > 500) {
        return NextResponse.json(
          { error: "Billing address must be 500 characters or fewer." },
          { status: 400 }
        );
      }
      billingAddress = trimmed || null;
    }

    if (body.tax_id !== undefined) {
      const trimmed = typeof body.tax_id === "string" ? body.tax_id.trim() : "";
      if (trimmed.length > 64) {
        return NextResponse.json(
          { error: "Tax ID must be 64 characters or fewer." },
          { status: 400 }
        );
      }
      taxId = trimmed || null;
    }

    if (
      billingEmail === undefined &&
      billingAddress === undefined &&
      taxId === undefined
    ) {
      return NextResponse.json(
        { error: "Provide billing_email, billing_address, or tax_id to update." },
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
    if (!bundle.subscription) {
      return NextResponse.json(
        { error: "Subscription not found for organization." },
        { status: 404 }
      );
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (billingEmail !== undefined) updatePayload.billing_email = billingEmail;
    if (billingAddress !== undefined) updatePayload.billing_address = billingAddress;
    if (taxId !== undefined) updatePayload.tax_id = taxId;

    let updatedSub = {
      ...bundle.subscription,
      ...updatePayload,
    };

    if (UUID_REGEX.test(ctx.organizationId)) {
      const writer = ctx.adminClient ?? ctx.db;
      const { data: savedSub, error: updateErr } = await writer
        .from("organization_subscriptions")
        .update(updatePayload)
        .eq("organization_id", ctx.organizationId)
        .select("*")
        .single();

      if (updateErr) {
        if (isMissingTableError(updateErr)) {
          return missingTableResponse("organization_subscriptions");
        }
        return NextResponse.json({ error: updateErr.message }, { status: 500 });
      }

      if (savedSub) {
        updatedSub = {
          ...updatedSub,
          ...(savedSub as Record<string, unknown>),
          plan: bundle.subscription.plan,
        };
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: "Billing information updated successfully.",
        subscription: updatedSub,
        billing: {
          billing_email: updatedSub.billing_email ?? null,
          billing_address: updatedSub.billing_address ?? null,
          tax_id: updatedSub.tax_id ?? null,
        },
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to update billing details.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
