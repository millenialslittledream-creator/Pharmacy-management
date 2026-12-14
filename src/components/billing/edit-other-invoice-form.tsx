"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChargesEditor,
  chargesSum,
  parseCharges,
  type ChargeRow,
} from "@/components/billing/charges-editor";
import { saveCheckout } from "@/lib/actions/billing";
import {
  PaymentSection,
  computeMoney,
  initialPayment,
  paymentInput,
} from "@/components/billing/payment-section";
import type { Database } from "@/lib/supabase/types";
import { errorMessage, unwrap } from "@/lib/action-result";

// Edit the charges of an "other" (consumables / other charges) bill.
export function EditOtherInvoiceForm({
  invoiceId,
  initialCharges,
  paymentMode,
  alreadyPaid,
  oldTotal,
  customerName,
}: {
  invoiceId: string;
  initialCharges: ChargeRow[];
  paymentMode: Database["public"]["Enums"]["payment_mode"];
  alreadyPaid: number;
  oldTotal: number;
  customerName: string | null;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ChargeRow[]>(initialCharges);
  const [isPending, startTransition] = useTransition();

  const [payment, setPayment] = useState(() => initialPayment(paymentMode));
  const total = Math.round(chargesSum(rows) * 100) / 100;
  const context = { billTotal: total, alreadyPaid, oldTotal, customerName };

  function handleSave() {
    const { charges, error } = parseCharges(rows);
    if (error) {
      toast.error(error);
      return;
    }
    if (charges.length === 0) {
      toast.error("Add at least one charge, or return this bill instead");
      return;
    }
    const { error: moneyError } = computeMoney(payment, context);
    if (moneyError) {
      toast.error(moneyError);
      return;
    }
    startTransition(async () => {
      try {
        unwrap(await saveCheckout(invoiceId, { charges, ...(await paymentInput(payment, context)) }));
        toast.success("Bill updated");
        router.push(`/billing/${invoiceId}`);
        router.refresh();
      } catch (err) {
        toast.error(errorMessage(err, "Failed to update the bill"));
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Edit other charges</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <ChargesEditor rows={rows} onChange={setRows} />
        <PaymentSection state={payment} onChange={setPayment} context={context} />
        <Button onClick={handleSave} disabled={isPending}>
          {isPending ? "Saving..." : "Save changes"}
        </Button>
      </CardContent>
    </Card>
  );
}
