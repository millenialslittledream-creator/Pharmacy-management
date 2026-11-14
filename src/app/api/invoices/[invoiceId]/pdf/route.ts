import { NextResponse } from "next/server";
import { getInvoiceDetail } from "@/lib/actions/billing";
import { generateInvoicePdf } from "@/lib/invoice-pdf";

// Download one bill (a medicine bill or an other-charges bill) as a PDF.
// Row-level security means only signed-in members of the bill's organization
// can read it.
export async function GET(_request: Request, { params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = await params;

  let detail: Awaited<ReturnType<typeof getInvoiceDetail>>;
  try {
    detail = await getInvoiceDetail(invoiceId);
  } catch {
    return new NextResponse("Bill not found", { status: 404 });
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

  const fileName = `${invoice.invoice_no}.pdf`.replace(/[^A-Za-z0-9._-]/g, "_");
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
