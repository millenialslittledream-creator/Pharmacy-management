import { NextResponse } from "next/server";
import { getCheckoutBills, getInvoiceDetail } from "@/lib/actions/billing";
import { requireOrgId } from "@/lib/actions/require-org";
import { combinedBillFor, generateCombinedBillPdf } from "@/lib/combined-bill-pdf";
import { generateInvoicePdf } from "@/lib/invoice-pdf";

function pdfResponse(pdf: Buffer, invoiceNo: string, inline: boolean) {
  const fileName = `${invoiceNo}.pdf`.replace(/[^A-Za-z0-9._-]/g, "_");
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

// A bill as a PDF: one bill, or the whole checkout for combined-bill
// organizations. `?inline` is what the Print button loads. Row-level security means only signed-in members of the bill's organization
// can read it.
export async function GET(request: Request, { params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;
  const inline = new URL(request.url).searchParams.has("inline");

  let detail: Awaited<ReturnType<typeof getInvoiceDetail>>;
  try {
    detail = await getInvoiceDetail(invoiceId);
  } catch {
    return new NextResponse("Bill not found", { status: 404 });
  }

  const combined = combinedBillFor((await requireOrgId()).orgId);
  if (combined) {
    const bills = await getCheckoutBills(invoiceId);
    return pdfResponse(await generateCombinedBillPdf(bills, combined.title), bills[0].invoice.invoice_no, inline);
  }

  const { invoice, items, charges } = detail;
  const org = invoice.organizations as unknown as {
    name: string;
    gstin: string | null;
    address: string | null;
    phone: string | null;
  } | null;
  const customer = invoice.customers as unknown as { name: string; phone: string | null } | null;
  const biller = invoice.biller as unknown as { full_name: string } | null;

  const pdf = await generateInvoicePdf(
    invoice,
    items,
    org ?? { name: "Invoice", gstin: null, address: null, phone: null },
    customer,
    biller?.full_name ?? null,
    charges,
  );

  return pdfResponse(pdf, invoice.invoice_no, inline);
}
