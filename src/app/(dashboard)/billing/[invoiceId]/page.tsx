import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { getInvoiceDetail } from "@/lib/actions/billing";
import { requireOrgId } from "@/lib/actions/require-org";
import { combinedBillFor } from "@/lib/combined-bill-pdf";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InvoiceCard } from "@/components/billing/invoice-card";
import { EditHistory } from "@/components/billing/edit-history";
import { PrintButton } from "@/components/billing/print-button";

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const { invoiceId } = await params;
  const { role, orgId } = await requireOrgId();
  const combined = combinedBillFor(orgId) !== null;

  let detail: Awaited<ReturnType<typeof getInvoiceDetail>>;
  try {
    detail = await getInvoiceDetail(invoiceId);
  } catch {
    notFound();
  }

  // A checkout with medicines + other charges is two bills. The page shows one
  // bill at a time; this bar switches between them, and Print / Download apply
  // to the bill on screen.
  const bills = detail.siblings.length > 1 ? detail.siblings : [];
  const total = bills.reduce((sum, b) => sum + b.grand_total, 0);
  const pending = bills.reduce((sum, b) => sum + (b.is_pending ? b.grand_total - b.amount_paid : 0), 0);
  const medicineBill = bills.find((b) => b.kind === "medicine") ?? null;
  const editId = medicineBill?.id ?? invoiceId;
  const editable =
    (role === "ceo" || role === "pharmacist") && (medicineBill ?? detail.invoice).status === "paid";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <Link href="/billing">
              <ArrowLeft className="size-4" />
              Back to billing
            </Link>
          </Button>
          <h1 className="text-3xl font-semibold tracking-tight">
            {detail.invoice.kind === "other" ? "Other-charges bill" : "Invoice"}
          </h1>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline">
            <Link href="/billing">New sale</Link>
          </Button>
          {editable && (
            <Button asChild variant="outline">
              <Link href={`/billing/${editId}/edit`}>Edit</Link>
            </Button>
          )}
          <Button asChild variant="outline" className="gap-2">
            <a href={`/api/invoices/${invoiceId}/pdf`} download>
              <Download className="size-4" />
              Download PDF
            </a>
          </Button>
          <PrintButton pdfUrl={combined ? `/api/invoices/${invoiceId}/pdf?inline` : undefined} />
        </div>
      </div>

      {bills.length > 0 && (
        <div className="mx-auto w-full max-w-2xl space-y-2 print:hidden">
          <p className="text-sm text-muted-foreground">
            This checkout has {bills.length} bills —{" "}
            {combined
              ? "Print and Download put them together on one bill."
              : "choose the one you want to view, print or download."}
          </p>
          <div role="tablist" className="grid gap-2 sm:grid-cols-2">
            {bills.map((bill) => {
              const selected = bill.id === invoiceId;
              return (
                <Link
                  key={bill.id}
                  href={`/billing/${bill.id}`}
                  role="tab"
                  aria-selected={selected}
                  className={`rounded-xl border px-4 py-3 text-sm transition-colors hover:bg-accent/40 ${
                    selected ? "border-primary bg-accent/40 ring-1 ring-primary" : ""
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">{bill.kind === "other" ? "Other charges" : "Medicines"}</span>
                    <span className="font-semibold">{bill.grand_total.toFixed(2)}</span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {bill.invoice_no}
                    {bill.is_pending && <Badge variant="destructive">Pending</Badge>}
                    {bill.status === "returned" && <Badge variant="destructive">returned</Badge>}
                  </span>
                </Link>
              );
            })}
          </div>
          <p className="text-right text-xs text-muted-foreground">
            Checkout total {total.toFixed(2)}
            {pending > 0 && <span className="ml-2 font-semibold text-destructive">· Pending {pending.toFixed(2)}</span>}
          </p>
        </div>
      )}

      <InvoiceCard detail={detail} />
      <EditHistory history={detail.history} />
    </div>
  );
}
