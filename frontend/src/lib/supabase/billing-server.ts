import { NextResponse } from "next/server";
import { SupabaseClient } from "@supabase/supabase-js";
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
  verifyOrgSession,
  VerifiedOrgSessionResult,
} from "./server";
import { isMissingTableError, missingTableResponse, UUID_REGEX } from "./org-api";
import {
  BillingCycle,
  Organization,
  OrganizationInvoice,
  OrganizationSubscription,
  SeatUsageSummary,
  SubscriptionPlan,
  SubscriptionPlanSlug,
} from "./types";

export const CANONICAL_PLANS: Array<{
  slug: SubscriptionPlanSlug;
  name: string;
  description: string;
  monthly_price_cents: number;
  annual_price_cents: number;
  seat_limit: number;
  features: string[];
  is_active: boolean;
  sort_order: number;
}> = [
  {
    slug: "starter",
    name: "Starter",
    description: "Essential workspace communication & collaboration for small teams.",
    monthly_price_cents: 2900,
    annual_price_cents: 29000,
    seat_limit: 10,
    features: [
      "Up to 10 active or invited seats",
      "Team & direct chat channels",
      "Shared organization calendar",
      "Kanban sprint task board",
      "Standard email support",
    ],
    is_active: true,
    sort_order: 1,
  },
  {
    slug: "growth",
    name: "Growth",
    description: "Scaled collaboration, domain policies & RBAC for growing organizations.",
    monthly_price_cents: 7900,
    annual_price_cents: 79000,
    seat_limit: 50,
    features: [
      "Up to 50 active or invited seats",
      "Allowed email domain enforcement",
      "Priority real-time notifications",
      "Role-based access control (Admin, Manager, Member)",
      "Priority support & audit history",
    ],
    is_active: true,
    sort_order: 2,
  },
  {
    slug: "enterprise",
    name: "Enterprise",
    description: "High-capacity multi-department deployment with dedicated governance.",
    monthly_price_cents: 19900,
    annual_price_cents: 199000,
    seat_limit: 250,
    features: [
      "Up to 250 active or invited seats",
      "Custom domain & session revocation controls",
      "Dedicated onboarding & SLA guarantee",
      "Invoice & tax ID compliance reporting",
      "24/7 enterprise security support",
    ],
    is_active: true,
    sort_order: 3,
  },
];

export interface OrgAdminContext {
  session: VerifiedOrgSessionResult;
  db: SupabaseClient;
  adminClient: SupabaseClient | null;
  organizationId: string;
  organization: Organization | null;
}

/**
 * Verifies an authenticated session and strictly enforces org_admin (or super_admin) role.
 * Manager and member roles receive 403 Forbidden.
 */
export async function requireOrgAdminContext(
  request: Request
): Promise<{ ctx: OrgAdminContext | null; errorResponse: NextResponse | null }> {
  const session = await verifyOrgSession(request);
  if (!session.user) {
    return {
      ctx: null,
      errorResponse: NextResponse.json(
        { error: session.error || "Authentication required." },
        { status: session.status || 401 }
      ),
    };
  }

  if (session.status === 403 || !session.isOrgAdmin) {
    return {
      ctx: null,
      errorResponse: NextResponse.json(
        {
          error:
            session.status === 403 && session.error
              ? session.error
              : "Forbidden: Organization Admin access required.",
        },
        { status: 403 }
      ),
    };
  }

  if (!session.organizationId) {
    return {
      ctx: null,
      errorResponse: NextResponse.json(
        { error: "Unable to resolve organization context." },
        { status: 403 }
      ),
    };
  }

  const adminClient = createSupabaseAdminClient();
  const ssrClient = await createSupabaseServerClient();
  const db = adminClient ?? ssrClient;

  return {
    ctx: {
      session,
      db,
      adminClient,
      organizationId: session.organizationId,
      organization: session.organization,
    },
    errorResponse: null,
  };
}

export function addBillingPeriod(startDate: Date, cycle: BillingCycle): Date {
  const next = new Date(startDate.getTime());
  if (cycle === "annual") {
    next.setUTCFullYear(next.getUTCFullYear() + 1);
  } else {
    next.setUTCMonth(next.getUTCMonth() + 1);
  }
  return next;
}

export function formatInvoiceNumber(date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `LC-${yyyy}${mm}-${suffix}`;
}

function normalizePlan(row: Record<string, unknown>): SubscriptionPlan {
  const rawFeatures = row.features;
  const features = Array.isArray(rawFeatures)
    ? rawFeatures.filter((f): f is string => typeof f === "string")
    : [];

  return {
    id: String(row.id),
    slug: String(row.slug) as SubscriptionPlanSlug,
    name: String(row.name),
    description: typeof row.description === "string" ? row.description : null,
    monthly_price_cents: Number(row.monthly_price_cents ?? 0),
    annual_price_cents: Number(row.annual_price_cents ?? 0),
    seat_limit: Number(row.seat_limit ?? 10),
    features,
    is_active: Boolean(row.is_active ?? true),
    sort_order: Number(row.sort_order ?? 0),
  };
}

/**
 * Loads active subscription plans from Supabase, seeding canonical plans if the table is empty.
 */
export async function listSubscriptionPlans(
  db: SupabaseClient,
  adminClient: SupabaseClient | null
): Promise<{ plans: SubscriptionPlan[]; errorResponse: NextResponse | null }> {
  const { data, error } = await db
    .from("subscription_plans")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (error) {
    if (isMissingTableError(error)) {
      return { plans: [], errorResponse: missingTableResponse("subscription_plans") };
    }
    return {
      plans: [],
      errorResponse: NextResponse.json({ error: error.message }, { status: 500 }),
    };
  }

  if (data && data.length > 0) {
    return {
      plans: data.map((row) => normalizePlan(row as Record<string, unknown>)),
      errorResponse: null,
    };
  }

  // Seed plans if table exists but is empty
  const writer = adminClient ?? db;
  const { data: seeded, error: seedError } = await writer
    .from("subscription_plans")
    .upsert(CANONICAL_PLANS, { onConflict: "slug" })
    .select("*")
    .order("sort_order", { ascending: true });

  if (seedError) {
    return {
      plans: [],
      errorResponse: NextResponse.json({ error: seedError.message }, { status: 500 }),
    };
  }

  return {
    plans: (seeded || []).map((row) => normalizePlan(row as Record<string, unknown>)),
    errorResponse: null,
  };
}

/**
 * Calculates live seat usage from organization_members:
 * active + invited count against seat_limit (deactivated accounts do not consume seats).
 */
export async function getOrganizationSeatUsage(
  db: SupabaseClient,
  organizationId: string,
  seatLimit: number
): Promise<SeatUsageSummary> {
  if (!UUID_REGEX.test(organizationId)) {
    return {
      active_count: 1,
      invited_count: 0,
      deactivated_count: 0,
      used_seats: 1,
      seat_limit: seatLimit,
      available_seats: Math.max(0, seatLimit - 1),
      is_limit_reached: 1 >= seatLimit,
    };
  }

  const { data: membersData, error } = await db
    .from("organization_members")
    .select("id, status")
    .eq("organization_id", organizationId);

  if (error) {
    console.warn("[billing-server] Seat usage lookup warning:", error.message);
  }

  const rows = membersData || [];
  let activeCount = 0;
  let invitedCount = 0;
  let deactivatedCount = 0;

  for (const row of rows) {
    const status = (row as { status?: string }).status;
    if (status === "active") activeCount += 1;
    else if (status === "invited") invitedCount += 1;
    else if (status === "deactivated") deactivatedCount += 1;
  }

  const usedSeats = activeCount + invitedCount;
  return {
    active_count: activeCount,
    invited_count: invitedCount,
    deactivated_count: deactivatedCount,
    used_seats: usedSeats,
    seat_limit: seatLimit,
    available_seats: Math.max(0, seatLimit - usedSeats),
    is_limit_reached: usedSeats >= seatLimit,
  };
}

/**
 * Ensures the organization has a persisted subscription row (provisioning Starter by default)
 * and returns subscription + plans + invoices + live seat usage.
 */
export async function getSubscriptionBundle(
  db: SupabaseClient,
  adminClient: SupabaseClient | null,
  organizationId: string,
  organization: Organization | null
): Promise<{
  subscription: OrganizationSubscription | null;
  plans: SubscriptionPlan[];
  invoices: OrganizationInvoice[];
  seatUsage: SeatUsageSummary | null;
  errorResponse: NextResponse | null;
}> {
  const { plans, errorResponse: plansErr } = await listSubscriptionPlans(db, adminClient);
  if (plansErr) {
    return {
      subscription: null,
      plans: [],
      invoices: [],
      seatUsage: null,
      errorResponse: plansErr,
    };
  }

  if (!UUID_REGEX.test(organizationId)) {
    const starter = plans.find((p) => p.slug === "starter") || plans[0];
    const now = new Date();
    const end = addBillingPeriod(now, "monthly");
    const fallbackSub: OrganizationSubscription = {
      id: `sub-${organizationId}`,
      organization_id: organizationId,
      plan_id: starter.id,
      billing_cycle: "monthly",
      status: "active",
      seat_limit: starter.seat_limit,
      current_period_start: now.toISOString(),
      current_period_end: end.toISOString(),
      billing_email: organization?.email || null,
      billing_address: null,
      tax_id: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
      plan: starter,
    };
    const seatUsage = await getOrganizationSeatUsage(db, organizationId, starter.seat_limit);
    return {
      subscription: fallbackSub,
      plans,
      invoices: [],
      seatUsage,
      errorResponse: null,
    };
  }

  const writer = adminClient ?? db;

  const { data: existingSub, error: subErr } = await writer
    .from("organization_subscriptions")
    .select("*")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (subErr) {
    if (isMissingTableError(subErr)) {
      return {
        subscription: null,
        plans,
        invoices: [],
        seatUsage: null,
        errorResponse: missingTableResponse("organization_subscriptions"),
      };
    }
    return {
      subscription: null,
      plans,
      invoices: [],
      seatUsage: null,
      errorResponse: NextResponse.json({ error: subErr.message }, { status: 500 }),
    };
  }

  let subRow = existingSub as Record<string, unknown> | null;

  if (!subRow) {
    const starterPlan = plans.find((p) => p.slug === "starter") || plans[0];
    const now = new Date();
    const periodEnd = addBillingPeriod(now, "monthly");

    const { data: insertedSub, error: insertSubErr } = await writer
      .from("organization_subscriptions")
      .insert({
        organization_id: organizationId,
        plan_id: starterPlan.id,
        billing_cycle: "monthly",
        status: "active",
        seat_limit: starterPlan.seat_limit,
        current_period_start: now.toISOString(),
        current_period_end: periodEnd.toISOString(),
        billing_email: organization?.email || null,
      })
      .select("*")
      .single();

    if (insertSubErr) {
      return {
        subscription: null,
        plans,
        invoices: [],
        seatUsage: null,
        errorResponse: NextResponse.json({ error: insertSubErr.message }, { status: 500 }),
      };
    }

    subRow = insertedSub as Record<string, unknown>;

    // Create initial invoice for provisioned subscription
    await writer
      .from("organization_invoices")
      .insert({
        organization_id: organizationId,
        subscription_id: String(subRow.id),
        invoice_number: formatInvoiceNumber(now),
        plan_name: starterPlan.name,
        billing_cycle: "monthly",
        amount_cents: starterPlan.monthly_price_cents,
        currency: "USD",
        status: "paid",
        period_start: now.toISOString(),
        period_end: periodEnd.toISOString(),
        issued_at: now.toISOString(),
        paid_at: now.toISOString(),
        billing_email: organization?.email || null,
      })
      .then(() => null);
  }

  const matchedPlan =
    plans.find((p) => p.id === String(subRow!.plan_id)) ||
    plans.find((p) => p.slug === "starter") ||
    plans[0] ||
    null;

  const subscription: OrganizationSubscription = {
    id: String(subRow.id),
    organization_id: String(subRow.organization_id),
    plan_id: String(subRow.plan_id),
    billing_cycle: (subRow.billing_cycle as BillingCycle) || "monthly",
    status: (subRow.status as OrganizationSubscription["status"]) || "active",
    seat_limit: Number(subRow.seat_limit ?? matchedPlan?.seat_limit ?? 10),
    current_period_start: String(subRow.current_period_start),
    current_period_end: String(subRow.current_period_end),
    billing_email: typeof subRow.billing_email === "string" ? subRow.billing_email : null,
    billing_address: typeof subRow.billing_address === "string" ? subRow.billing_address : null,
    tax_id: typeof subRow.tax_id === "string" ? subRow.tax_id : null,
    created_at: String(subRow.created_at),
    updated_at: String(subRow.updated_at),
    plan: matchedPlan,
  };

  const { data: invoicesData, error: invErr } = await writer
    .from("organization_invoices")
    .select("*")
    .eq("organization_id", organizationId)
    .order("issued_at", { ascending: false });

  if (invErr && isMissingTableError(invErr)) {
    return {
      subscription: null,
      plans,
      invoices: [],
      seatUsage: null,
      errorResponse: missingTableResponse("organization_invoices"),
    };
  }

  let invoices = (invoicesData || []) as OrganizationInvoice[];

  // Ensure an organization with an active subscription has at least an initial invoice record
  if (invoices.length === 0 && matchedPlan) {
    const amount =
      subscription.billing_cycle === "annual"
        ? matchedPlan.annual_price_cents
        : matchedPlan.monthly_price_cents;
    const { data: seededInv } = await writer
      .from("organization_invoices")
      .insert({
        organization_id: organizationId,
        subscription_id: subscription.id,
        invoice_number: formatInvoiceNumber(new Date(subscription.current_period_start)),
        plan_name: matchedPlan.name,
        billing_cycle: subscription.billing_cycle,
        amount_cents: amount,
        currency: "USD",
        status: "paid",
        period_start: subscription.current_period_start,
        period_end: subscription.current_period_end,
        issued_at: subscription.current_period_start,
        paid_at: subscription.current_period_start,
        billing_email: subscription.billing_email,
        billing_address: subscription.billing_address,
        tax_id: subscription.tax_id,
      })
      .select("*")
      .maybeSingle();

    if (seededInv) {
      invoices = [seededInv as OrganizationInvoice];
    }
  }

  const seatUsage = await getOrganizationSeatUsage(
    writer,
    organizationId,
    subscription.seat_limit
  );

  return {
    subscription,
    plans,
    invoices,
    seatUsage,
    errorResponse: null,
  };
}

/**
 * Shared seat enforcement check used when inviting, adding, or reactivating employees.
 * Blocks when (active + invited) >= seat_limit.
 */
export async function enforceSeatLimitAvailable(
  db: SupabaseClient,
  adminClient: SupabaseClient | null,
  organizationId: string,
  organization: Organization | null
): Promise<{
  allowed: boolean;
  seatUsage: SeatUsageSummary;
  planName: string;
  errorResponse: NextResponse | null;
}> {
  const writer = adminClient ?? db;
  let seatLimit = 10;
  let planName = "Starter";

  if (UUID_REGEX.test(organizationId)) {
    const { data: subRow, error: subErr } = await writer
      .from("organization_subscriptions")
      .select("seat_limit, plan_id")
      .eq("organization_id", organizationId)
      .maybeSingle();

    if (!subErr && subRow) {
      seatLimit = Number(subRow.seat_limit ?? 10);
      if (subRow.plan_id) {
        const { data: planRow } = await writer
          .from("subscription_plans")
          .select("name")
          .eq("id", subRow.plan_id)
          .maybeSingle();
        if (planRow?.name) {
          planName = String(planRow.name);
        }
      }
    } else if (subErr && !isMissingTableError(subErr)) {
      console.warn("[billing-server] Subscription lookup warning:", subErr.message);
    } else if (!subErr && !subRow) {
      // Auto-provision Starter subscription if tables exist
      const bundle = await getSubscriptionBundle(db, adminClient, organizationId, organization);
      if (bundle.subscription) {
        seatLimit = bundle.subscription.seat_limit;
        planName = bundle.subscription.plan?.name || "Starter";
      }
    }
  }

  const seatUsage = await getOrganizationSeatUsage(writer, organizationId, seatLimit);

  if (seatUsage.used_seats >= seatUsage.seat_limit) {
    return {
      allowed: false,
      seatUsage,
      planName,
      errorResponse: NextResponse.json(
        {
          error: `Seat limit reached (${seatUsage.used_seats}/${seatUsage.seat_limit} seats used on the ${planName} plan). Upgrade your plan or deactivate unused accounts before inviting new employees.`,
          code: "SEAT_LIMIT_REACHED",
          planName,
          seatUsage,
        },
        { status: 409 }
      ),
    };
  }

  return {
    allowed: true,
    seatUsage,
    planName,
    errorResponse: null,
  };
}

function escapePdfText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[^\x20-\x7E]/g, " ");
}

function formatCentsUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDateUtc(iso?: string | null): string {
  if (!iso) return "N/A";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "N/A";
  return d.toISOString().slice(0, 10);
}

/**
 * Generates a valid, standards-compliant single-page PDF binary for an organization invoice.
 */
export function generateInvoicePdfBuffer(
  invoice: OrganizationInvoice,
  organizationName: string
): Buffer {
  const lines: Array<{ text: string; size: number; bold?: boolean; y: number; x?: number }> = [
    { text: "TRAVLUME CONNECT", size: 18, bold: true, x: 54, y: 740 },
    { text: "OFFICIAL SUBSCRIPTION INVOICE", size: 10, bold: false, x: 54, y: 722 },
    { text: `Invoice #: ${invoice.invoice_number}`, size: 11, bold: true, x: 370, y: 740 },
    { text: `Status: ${invoice.status.toUpperCase()}`, size: 10, bold: true, x: 370, y: 722 },
    { text: `Issued Date: ${formatDateUtc(invoice.issued_at)}`, size: 10, x: 370, y: 706 },

    { text: "BILLED TO", size: 9, bold: true, x: 54, y: 670 },
    { text: organizationName || "Organization Workspace", size: 12, bold: true, x: 54, y: 652 },
    { text: `Billing Email: ${invoice.billing_email || "Not provided"}`, size: 10, x: 54, y: 635 },
    {
      text: `Billing Address: ${(invoice.billing_address || "Not provided").replace(/\s+/g, " ").slice(0, 75)}`,
      size: 10,
      x: 54,
      y: 618,
    },
    { text: `Tax ID / VAT: ${invoice.tax_id || "Not provided"}`, size: 10, x: 54, y: 601 },

    { text: "SUBSCRIPTION SUMMARY", size: 9, bold: true, x: 54, y: 558 },
    { text: "Description", size: 10, bold: true, x: 54, y: 534 },
    { text: "Billing Cycle", size: 10, bold: true, x: 260, y: 534 },
    { text: "Period", size: 10, bold: true, x: 350, y: 534 },
    { text: "Amount", size: 10, bold: true, x: 490, y: 534 },

    { text: `${invoice.plan_name} Plan`, size: 10, x: 54, y: 506 },
    {
      text: invoice.billing_cycle === "annual" ? "Annual" : "Monthly",
      size: 10,
      x: 260,
      y: 506,
    },
    {
      text: `${formatDateUtc(invoice.period_start)} to ${formatDateUtc(invoice.period_end)}`,
      size: 9,
      x: 350,
      y: 506,
    },
    {
      text: `${formatCentsUsd(invoice.amount_cents)} ${invoice.currency || "USD"}`,
      size: 10,
      bold: true,
      x: 490,
      y: 506,
    },

    { text: "TOTAL PAID", size: 11, bold: true, x: 380, y: 452 },
    {
      text: `${formatCentsUsd(invoice.amount_cents)} ${invoice.currency || "USD"}`,
      size: 13,
      bold: true,
      x: 485,
      y: 452,
    },
    {
      text: `Paid Date: ${formatDateUtc(invoice.paid_at || invoice.issued_at)}`,
      size: 9,
      x: 54,
      y: 452,
    },

    {
      text: "Thank you for choosing TravLume Connect. Keep this invoice for your accounting records.",
      size: 9,
      x: 54,
      y: 100,
    },
  ];

  const streamOps: string[] = [
    "0.14 0.20 0.33 RG",
    "1.5 w",
    "54 696 m 558 696 l S",
    "0.88 0.91 0.94 RG",
    "0.8 w",
    "54 524 m 558 524 l S",
    "54 480 m 558 480 l S",
    "54 434 m 558 434 l S",
  ];

  for (const item of lines) {
    const fontRef = item.bold ? "/F2" : "/F1";
    const x = item.x ?? 54;
    streamOps.push(
      `BT ${fontRef} ${item.size} Tf 0.06 0.09 0.16 rg ${x} ${item.y} Td (${escapePdfText(item.text)}) Tj ET`
    );
  }

  const streamContent = streamOps.join("\n");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, "utf8");
}
