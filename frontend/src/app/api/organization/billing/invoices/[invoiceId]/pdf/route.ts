import { NextResponse } from "next/server";
import {
  generateInvoicePdfBuffer,
  requireOrgAdminContext,
} from "@/lib/supabase/billing-server";
import { isMissingTableError, missingTableResponse, UUID_REGEX } from "@/lib/supabase/org-api";
import { OrganizationInvoice } from "@/lib/supabase/types";

// GET /api/organization/billing/invoices/[invoiceId]/pdf - Org Admin only: download invoice PDF
export async function GET(
  request: Request,
  context: { params: Promise<{ invoiceId: string }> }
) {
  try {
    const { ctx, errorResponse } = await requireOrgAdminContext(request);
    if (errorResponse || !ctx) return errorResponse!;

    const { invoiceId } = await context.params;
    const trimmedId = invoiceId?.trim();
    if (!trimmedId || !UUID_REGEX.test(trimmedId)) {
      return NextResponse.json(
        { error: "A valid invoice ID is required." },
        { status: 400 }
      );
    }

    const reader = ctx.adminClient ?? ctx.db;
    const { data: invoiceRow, error } = await reader
      .from("organization_invoices")
      .select("*")
      .eq("id", trimmedId)
      .eq("organization_id", ctx.organizationId)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return missingTableResponse("organization_invoices");
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!invoiceRow) {
      return NextResponse.json(
        { error: "Invoice not found for this organization." },
        { status: 404 }
      );
    }

    const invoice = invoiceRow as OrganizationInvoice;
    const orgName = ctx.organization?.name || "Organization Workspace";
    const pdfBuffer = generateInvoicePdfBuffer(invoice, orgName);
    const safeFilename = `${invoice.invoice_number.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    const msg =
      err instanceof Error ? err.message : "Failed to generate invoice PDF.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
