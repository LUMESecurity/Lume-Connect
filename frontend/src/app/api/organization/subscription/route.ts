import { NextResponse } from "next/server";
import {
  getSubscriptionBundle,
  requireOrgAdminContext,
} from "@/lib/supabase/billing-server";

// GET /api/organization/subscription - Org Admin only: fetch current plan, seat usage, plans & invoices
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

    if (bundle.errorResponse) {
      return bundle.errorResponse;
    }

    return NextResponse.json(
      {
        success: true,
        subscription: bundle.subscription,
        plans: bundle.plans,
        invoices: bundle.invoices,
        seatUsage: bundle.seatUsage,
        organization: ctx.organization,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to load subscription details.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
