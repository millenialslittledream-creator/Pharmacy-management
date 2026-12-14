"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CustomerCombobox, type CustomerOption } from "@/components/billing/customer-combobox";
import { createQuickCustomer } from "@/lib/actions/billing";
import { unwrap } from "@/lib/action-result";
import type { Database } from "@/lib/supabase/types";

type PaymentMode = Database["public"]["Enums"]["payment_mode"];
type ReceivedMethod = "cash" | "card" | "upi";

export type PaymentState = {
  mode: PaymentMode;
  /** null = not corrected by the user */
  totalReceived: string | null;
  receivedNow: string;
  receivedMethod: ReceivedMethod;
  customer: CustomerOption | null;
  newName: string;
  newPhone: string;
};

export type PaymentContext = {
  billTotal: number;
  /** money already recorded across the checkout, and its total before editing */
  alreadyPaid: number;
  oldTotal: number;
  customerName: string | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function initialPayment(mode: PaymentMode): PaymentState {
  return {
    mode,
    totalReceived: null,
    receivedNow: "",
    receivedMethod: mode === "card" || mode === "upi" ? mode : "cash",
    customer: null,
    newName: "",
    newPhone: "",
  };
}

// Mirrors the rules in the save_checkout database function.
export function computeMoney(state: PaymentState, ctx: PaymentContext) {
  const now = round2(Math.max(0, Number(state.receivedNow) || 0));
  const untouched = state.totalReceived === null;
  // an older bill already showing more than its total is left alone unless edited
  const keep = untouched && now === 0 && ctx.alreadyPaid > ctx.oldTotal;
  const base = untouched
    ? keep
      ? ctx.alreadyPaid
      : Math.min(ctx.alreadyPaid, ctx.billTotal)
    : round2(Math.max(0, Number(state.totalReceived) || 0));
  const received = round2(base + now);
  const pending = keep ? 0 : Math.max(0, round2(ctx.billTotal - received));
  const refund = untouched && !keep && ctx.alreadyPaid > ctx.billTotal ? round2(ctx.alreadyPaid - ctx.billTotal) : 0;

  let error: string | null = null;
  if (!keep && received > round2(ctx.billTotal)) {
    error = `The amount received (${received.toFixed(2)}) is more than the bill total (${ctx.billTotal.toFixed(2)})`;
  } else if (pending > 0 && !ctx.customerName && !state.customer && !state.newName.trim()) {
    error = "Select or add a customer so the remaining amount can be kept as pending";
  }
  return { now, keep, base, received, pending, refund, error };
}

// The payment fields to send to the server, creating a walk-in's new customer first.
export async function paymentInput(state: PaymentState, ctx: PaymentContext) {
  const money = computeMoney(state, ctx);
  let customerId: string | undefined;
  if (!ctx.customerName) {
    customerId = state.customer?.id;
    if (!customerId && money.pending > 0 && state.newName.trim()) {
      customerId = unwrap(await createQuickCustomer(state.newName.trim(), state.newPhone.trim() || undefined)).id;
    }
  }
  return {
    paymentMode: state.mode,
    customerId,
    totalReceived: state.totalReceived === null ? undefined : money.base,
    receivedNow: money.now,
    receivedMethod: state.receivedMethod,
  };
}

export function PaymentSection({
  state,
  onChange,
  context,
}: {
  state: PaymentState;
  onChange: (next: PaymentState) => void;
  context: PaymentContext;
}) {
  const money = computeMoney(state, context);
  const set = (patch: Partial<PaymentState>) => onChange({ ...state, ...patch });

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p className="font-medium">Payment</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Payment mode</Label>
          <Select value={state.mode} onValueChange={(v) => set({ mode: v as PaymentMode })}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cash">Cash</SelectItem>
              <SelectItem value="card">Card</SelectItem>
              <SelectItem value="upi">UPI</SelectItem>
              <SelectItem value="credit">Credit</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="total-received">Total received so far</Label>
          <Input
            id="total-received"
            type="number"
            min={0}
            value={state.totalReceived ?? money.base.toFixed(2)}
            onChange={(e) => set({ totalReceived: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">Change this only to correct what was recorded.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="received-now">Amount received now</Label>
          <Input
            id="received-now"
            type="number"
            min={0}
            placeholder="0.00"
            value={state.receivedNow}
            onChange={(e) => set({ receivedNow: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Received now by</Label>
          <Select value={state.receivedMethod} onValueChange={(v) => set({ receivedMethod: v as ReceivedMethod })}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cash">Cash</SelectItem>
              <SelectItem value="card">Card</SelectItem>
              <SelectItem value="upi">UPI</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="max-w-xs space-y-1 text-sm">
        <div className="flex justify-between">
          <span>Bill total</span>
          <span>{context.billTotal.toFixed(2)}</span>
        </div>
        <div className="flex justify-between">
          <span>Received</span>
          <span>{money.received.toFixed(2)}</span>
        </div>
        <div className={`flex justify-between font-semibold ${money.pending > 0 ? "text-destructive" : ""}`}>
          <span>Remaining balance</span>
          <span>{money.pending.toFixed(2)}</span>
        </div>
      </div>

      {money.refund > 0 && (
        <p className="text-sm font-medium text-destructive">
          The bill is now lower than what was received — return {money.refund.toFixed(2)} to the customer.
        </p>
      )}
      {money.keep && (
        <p className="text-sm text-muted-foreground">
          This bill records more money than its total. It stays as it is unless you change the figure.
        </p>
      )}

      {money.pending > 0 && !context.customerName && (
        <div className="space-y-2 rounded-lg border border-dashed p-3">
          <p className="text-sm">A customer is needed to keep {money.pending.toFixed(2)} pending.</p>
          <CustomerCombobox value={state.customer} onSelect={(customer) => set({ customer })} />
          {state.customer ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => set({ customer: null })}>
              Change customer
            </Button>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              <Input placeholder="New customer name" value={state.newName} onChange={(e) => set({ newName: e.target.value })} />
              <Input placeholder="Phone number" value={state.newPhone} onChange={(e) => set({ newPhone: e.target.value })} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
