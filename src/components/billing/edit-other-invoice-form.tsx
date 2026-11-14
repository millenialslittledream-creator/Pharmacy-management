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
import { editOtherInvoice } from "@/lib/actions/billing";
import { errorMessage, unwrap } from "@/lib/action-result";

// Edit the charges of an "other" (consumables / other charges) bill.
export function EditOtherInvoiceForm({
  invoiceId,
  initialCharges,
  amountPaid,
}: {
  invoiceId: string;
  initialCharges: ChargeRow[];
  amountPaid: number;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ChargeRow[]>(initialCharges);
  const [isPending, startTransition] = useTransition();

  const total = chargesSum(rows);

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
    if (total < amountPaid) {
      toast.error(`The total can't be below the ${amountPaid.toFixed(2)} already paid`);
      return;
    }
    startTransition(async () => {
      try {
        unwrap(await editOtherInvoice(invoiceId, charges));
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
        <div className="max-w-xs space-y-1 border-t pt-3 text-sm">
          <div className="flex justify-between text-base font-semibold">
            <span>Total</span>
            <span>{total.toFixed(2)}</span>
          </div>
          {amountPaid > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <span>Already paid</span>
              <span>{amountPaid.toFixed(2)}</span>
            </div>
          )}
        </div>
        <Button onClick={handleSave} disabled={isPending}>
          {isPending ? "Saving..." : "Save changes"}
        </Button>
      </CardContent>
    </Card>
  );
}
