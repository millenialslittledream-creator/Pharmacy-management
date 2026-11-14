import { formatMonthYear } from "@/lib/dates";
import type { getInvoiceDetail } from "@/lib/actions/billing";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RecordPaymentDialog } from "@/components/billing/record-payment-dialog";

type Detail = Awaited<ReturnType<typeof getInvoiceDetail>>;

// One printable bill. A checkout with medicines + other charges shows two of
// these on the same page.
export function InvoiceCard({ detail }: { detail: Detail }) {
  const { invoice, items, charges } = detail;
  const isOther = invoice.kind === "other";
  const customer = invoice.customers as unknown as { name: string; phone: string | null } | null;
  const org = invoice.organizations as unknown as {
    name: string;
    gstin: string | null;
    address: string | null;
    phone: string | null;
  } | null;
  const biller = invoice.biller as unknown as { full_name: string } | null;
  const editor = invoice.editor as unknown as { full_name: string } | null;
  const hasTax = invoice.cgst_total > 0 || invoice.sgst_total > 0;

  return (
    <Card className="mx-auto w-full max-w-2xl print:shadow-none print:ring-0">
      <CardHeader className="flex flex-col gap-1 border-b">
        <div className="flex items-center justify-between">
          <CardTitle className="text-xl">{org?.name ?? "Invoice"}</CardTitle>
          <div className="flex items-center gap-1.5">
            <Badge variant="outline">{isOther ? "Other charges" : "Medicines"}</Badge>
            <Badge variant={invoice.status === "returned" ? "destructive" : "secondary"}>{invoice.status}</Badge>
            {invoice.is_free && <Badge variant="outline">Free</Badge>}
            {invoice.is_pending && <Badge variant="destructive">Pending</Badge>}
          </div>
        </div>
        {(org?.address || org?.phone || org?.gstin) && (
          <p className="text-xs text-muted-foreground">
            {[org?.address, org?.phone].filter(Boolean).join(" · ")}
            {org?.gstin ? ` · GSTIN: ${org.gstin}` : ""}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {invoice.invoice_no} &middot; {new Date(invoice.created_at).toLocaleString()}
        </p>
        {customer && (
          <p className="text-sm text-muted-foreground">
            Billed to: {customer.name}
            {customer.phone ? ` (${customer.phone})` : ""}
          </p>
        )}
        {biller?.full_name && <p className="text-sm text-muted-foreground">Billed by: {biller.full_name}</p>}
        {invoice.edited_at && (
          <p className="text-sm text-muted-foreground">
            Edited by {editor?.full_name ?? "—"} on {new Date(invoice.edited_at).toLocaleString()}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {!isOther && (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="py-2">S.No</th>
                <th className="py-2">Medicine</th>
                <th className="py-2">HSN</th>
                <th className="py-2">Expiry</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Disc %</th>
                <th className="py-2 text-right">Taxable</th>
                {hasTax && <th className="py-2 text-right">Tax</th>}
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => {
                const batch = item.medicine_batches as unknown as {
                  batch_no: string;
                  expiry_date: string | null;
                  medicines: { name: string; unit: string | null; hsn_code: string | null } | null;
                } | null;
                return (
                  <tr key={item.id} className="border-b last:border-0">
                    <td className="py-2 text-muted-foreground">{index + 1}</td>
                    <td className="py-2">
                      {batch?.medicines?.name ?? "—"}
                      <span className="ml-1 text-xs text-muted-foreground">{batch?.batch_no}</span>
                    </td>
                    <td className="py-2 text-xs text-muted-foreground">{batch?.medicines?.hsn_code ?? "—"}</td>
                    <td className="py-2 text-xs text-muted-foreground">{formatMonthYear(batch?.expiry_date)}</td>
                    <td className="py-2 text-right">{item.qty}</td>
                    <td className="py-2 text-right">{item.unit_rate.toFixed(2)}</td>
                    <td className="py-2 text-right">{item.discount_pct}</td>
                    <td className="py-2 text-right">{item.line_total.toFixed(2)}</td>
                    {hasTax && (
                      <td className="py-2 text-right text-xs text-muted-foreground">
                        {item.tax_rate > 0 ? `${item.tax_rate}% · ${item.tax_amount.toFixed(2)}` : "—"}
                      </td>
                    )}
                    <td className="py-2 text-right">{(item.line_total + item.tax_amount).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {charges.length > 0 && (
          <div className="space-y-1 border-t pt-3 text-sm">
            <p className="text-xs font-medium uppercase text-muted-foreground">
              {isOther ? "Charges" : "Consumables / other charges"}
            </p>
            {charges.map((c) => (
              <div key={c.id} className="flex justify-between">
                <span>{c.name}</span>
                <span>{c.amount.toFixed(2)}</span>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-1 border-t pt-3 text-sm">
          {!isOther && (
            <div className="flex justify-between">
              <span>Taxable value</span>
              <span>{invoice.taxable_value.toFixed(2)}</span>
            </div>
          )}
          {!isOther && hasTax && (
            <>
              <div className="flex justify-between text-muted-foreground">
                <span>CGST</span>
                <span>{invoice.cgst_total.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>SGST</span>
                <span>{invoice.sgst_total.toFixed(2)}</span>
              </div>
            </>
          )}
          {!isOther && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span>-{invoice.discount_total.toFixed(2)}</span>
            </div>
          )}
          {!isOther && charges.length > 0 && (
            <div className="flex justify-between">
              <span>Consumables / other charges</span>
              <span>+{invoice.charges_total.toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-semibold">
            <span>Grand total</span>
            <span>{invoice.grand_total.toFixed(2)}</span>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <span>Payment mode</span>
            <span className="capitalize">{invoice.payment_mode}</span>
          </div>
          {invoice.grand_total !== invoice.amount_paid && (
            <>
              <div className="flex justify-between text-muted-foreground">
                <span>Amount paid</span>
                <span>{invoice.amount_paid.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-semibold text-destructive">
                <span>Pending</span>
                <span>{(invoice.grand_total - invoice.amount_paid).toFixed(2)}</span>
              </div>
              {invoice.payment_due_at && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Due by</span>
                  <span>{new Date(invoice.payment_due_at).toLocaleString()}</span>
                </div>
              )}
              {invoice.is_pending && (
                <div className="pt-2 print:hidden">
                  <RecordPaymentDialog
                    invoiceId={invoice.id}
                    pendingAmount={invoice.grand_total - invoice.amount_paid}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
