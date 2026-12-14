"use client";

import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listInvoices, returnInvoice, type InvoiceFilters } from "@/lib/actions/billing";
import { PaginationControls } from "@/components/ui/pagination-controls";
import type { Database } from "@/lib/supabase/types";
import { errorMessage, unwrap } from "@/lib/action-result";

const PAGE_SIZE = 20;

type Invoice = {
  id: string;
  invoice_no: string;
  created_at: string;
  payment_mode: Database["public"]["Enums"]["payment_mode"];
  status: Database["public"]["Enums"]["invoice_status"];
  grand_total: number;
  discount_total: number;
  is_free: boolean;
  edited_at: string | null;
  amount_paid: number;
  is_pending: boolean;
  kind: "medicine" | "other";
  checkout_id: string | null;
  customers: { name: string } | null;
  biller: { full_name: string } | null;
  editor: { full_name: string } | null;
};

const ALL = "__all__";

type Group = { key: string; bills: Invoice[] };

function EditedBadge({ inv }: { inv: Invoice | undefined }) {
  if (!inv?.edited_at) return null;
  return <Badge variant="outline">Edited{inv.editor ? ` by ${inv.editor.full_name}` : ""}</Badge>;
}

function StatusBadges({ inv }: { inv: Invoice }) {
  return (
    <>
      <Badge variant={inv.status === "returned" ? "destructive" : "secondary"}>{inv.status}</Badge>
      {inv.is_free && <Badge variant="outline">Free</Badge>}
      <EditedBadge inv={inv} />
      {inv.is_pending && <Badge variant="destructive">Pending</Badge>}
    </>
  );
}

function BillRow({
  inv,
  canEdit,
  onReturn,
  sub = false,
}: {
  inv: Invoice;
  canEdit: boolean;
  onReturn: (id: string) => void;
  sub?: boolean;
}) {
  return (
    <TableRow className={sub ? "bg-muted/30" : undefined}>
      <TableCell className={sub ? "pl-10 font-medium" : "font-medium"}>
        <Link href={`/billing/${inv.id}`} className="hover:underline">
          {inv.invoice_no}
        </Link>
        {(sub || inv.kind === "other") && (
          <Badge variant="outline" className="ml-2">
            {inv.kind === "other" ? "Other" : "Medicines"}
          </Badge>
        )}
      </TableCell>
      <TableCell>{new Date(inv.created_at).toLocaleString()}</TableCell>
      <TableCell>{inv.customers?.name ?? "Walk-in"}</TableCell>
      <TableCell className="text-muted-foreground">{inv.biller?.full_name ?? "—"}</TableCell>
      <TableCell className="capitalize">{inv.payment_mode}</TableCell>
      <TableCell className="flex flex-wrap gap-1">
        <StatusBadges inv={inv} />
      </TableCell>
      <TableCell className="text-right">
        {inv.grand_total.toFixed(2)}
        {inv.is_pending && (
          <div className="text-xs text-destructive">{(inv.grand_total - inv.amount_paid).toFixed(2)} pending</div>
        )}
      </TableCell>
      <TableCell className="flex justify-end gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href={`/billing/${inv.id}`}>View</Link>
        </Button>
        {canEdit && inv.status === "paid" && !(sub && inv.kind === "other") && (
          <Button asChild variant="outline" size="sm">
            <Link href={`/billing/${inv.id}/edit`}>Edit</Link>
          </Button>
        )}
        {inv.status === "paid" && (
          <Button variant="outline" size="sm" onClick={() => onReturn(inv.id)}>
            Return
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

// One bar for a checkout that produced two bills (medicines + other charges);
// opening it shows the two sub-bills.
function CheckoutRows({
  group,
  expanded,
  onToggle,
  canEdit,
  onReturn,
}: {
  group: Group;
  expanded: boolean;
  onToggle: () => void;
  canEdit: boolean;
  onReturn: (id: string) => void;
}) {
  const { bills } = group;
  const lead = bills.find((b) => b.kind === "medicine") ?? bills[0];
  const total = bills.reduce((sum, b) => sum + b.grand_total, 0);
  const pending = bills.reduce((sum, b) => sum + (b.is_pending ? b.grand_total - b.amount_paid : 0), 0);
  const allReturned = bills.every((b) => b.status === "returned");

  return (
    <Fragment>
      <TableRow className="cursor-pointer" onClick={onToggle} aria-expanded={expanded}>
        <TableCell className="font-medium">
          <span className="inline-flex items-center gap-1.5">
            {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            {lead.invoice_no}
            <Badge variant="outline">{bills.length} bills</Badge>
          </span>
        </TableCell>
        <TableCell>{new Date(lead.created_at).toLocaleString()}</TableCell>
        <TableCell>{lead.customers?.name ?? "Walk-in"}</TableCell>
        <TableCell className="text-muted-foreground">{lead.biller?.full_name ?? "—"}</TableCell>
        <TableCell className="capitalize">{lead.payment_mode}</TableCell>
        <TableCell className="flex flex-wrap gap-1">
          <Badge variant={allReturned ? "destructive" : "secondary"}>{allReturned ? "returned" : "paid"}</Badge>
          {pending > 0 && <Badge variant="destructive">Pending</Badge>}
          {/* the most recently edited bill of the checkout */}
          <EditedBadge inv={bills.filter((b) => b.edited_at).sort((a, b) => b.edited_at!.localeCompare(a.edited_at!))[0]} />
        </TableCell>
        <TableCell className="text-right">
          {total.toFixed(2)}
          {pending > 0 && <div className="text-xs text-destructive">{pending.toFixed(2)} pending</div>}
        </TableCell>
        <TableCell className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
          <Button asChild variant="outline" size="sm">
            <Link href={`/billing/${lead.id}`}>View</Link>
          </Button>
          {canEdit && lead.status === "paid" && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/billing/${lead.id}/edit`}>Edit</Link>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onToggle}>
            {expanded ? "Hide bills" : "Show bills"}
          </Button>
        </TableCell>
      </TableRow>
      {expanded &&
        bills.map((bill) => (
          <BillRow key={bill.id} inv={bill} canEdit={canEdit} onReturn={onReturn} sub />
        ))}
    </Fragment>
  );
}

export function InvoiceList({
  canEdit,
  initialPendingOnly = false,
}: {
  canEdit: boolean;
  initialPendingOnly?: boolean;
}) {
  const [filters, setFilters] = useState<InvoiceFilters>(
    initialPendingOnly ? { pendingOnly: true } : {},
  );
  const [customerName, setCustomerName] = useState("");
  const [medicineName, setMedicineName] = useState("");
  const [page, setPage] = useState(1);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [count, setCount] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Bills made in one checkout (medicines + other charges) are shown as one bar.
  const groups = useMemo<Group[]>(() => {
    const out: Group[] = [];
    const byCheckout = new Map<string, Group>();
    for (const inv of invoices) {
      if (!inv.checkout_id) {
        out.push({ key: inv.id, bills: [inv] });
        continue;
      }
      const existing = byCheckout.get(inv.checkout_id);
      if (existing) {
        existing.bills.push(inv);
      } else {
        const created = { key: inv.checkout_id, bills: [inv] };
        byCheckout.set(inv.checkout_id, created);
        out.push(created);
      }
    }
    out.forEach((g) => g.bills.sort((a, b) => a.kind.localeCompare(b.kind)));
    return out;
  }, [invoices]);

  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  const [isPending, startTransition] = useTransition();

  function refetch(next: InvoiceFilters, nextPage = page) {
    startTransition(async () => {
      const result = await listInvoices(next, nextPage, PAGE_SIZE);
      setInvoices(result.data as unknown as Invoice[]);
      setCount(result.count);
    });
  }

  useEffect(() => {
    refetch(filters, page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    const handle = setTimeout(() => {
      const next = {
        ...filters,
        customerName: customerName || undefined,
        medicineName: medicineName || undefined,
      };
      setFilters(next);
      setPage(1);
      refetch(next, 1);
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerName, medicineName]);

  function updateFilter(patch: Partial<InvoiceFilters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    setPage(1);
    refetch(next, 1);
  }

  function handleReturn(id: string) {
    startTransition(async () => {
      try {
        unwrap(await returnInvoice(id));
        toast.success("Invoice returned and stock restored");
        refetch(filters, page);
      } catch (err) {
        toast.error(errorMessage(err, "Return failed"));
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label className="mb-1.5 block text-xs">From</Label>
          <Input
            type="date"
            onChange={(e) => updateFilter({ from: e.target.value || undefined })}
          />
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">To</Label>
          <Input type="date" onChange={(e) => updateFilter({ to: e.target.value || undefined })} />
        </div>
        <div className="min-w-48">
          <Label className="mb-1.5 block text-xs">Customer</Label>
          <Input
            placeholder="Search customer..."
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
        </div>
        <div className="min-w-48">
          <Label className="mb-1.5 block text-xs">Medicine</Label>
          <Input
            placeholder="Search medicine..."
            value={medicineName}
            onChange={(e) => setMedicineName(e.target.value)}
          />
        </div>
        <div className="w-40">
          <Label className="mb-1.5 block text-xs">Payment mode</Label>
          <Select
            onValueChange={(v) => updateFilter({ paymentMode: v === ALL ? undefined : (v as Database["public"]["Enums"]["payment_mode"]) })}
            defaultValue={ALL}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All</SelectItem>
              <SelectItem value="cash">Cash</SelectItem>
              <SelectItem value="card">Card</SelectItem>
              <SelectItem value="upi">UPI</SelectItem>
              <SelectItem value="credit">Credit</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="w-40">
          <Label className="mb-1.5 block text-xs">Status</Label>
          <Select
            onValueChange={(v) => updateFilter({ status: v === ALL ? undefined : (v as Database["public"]["Enums"]["invoice_status"]) })}
            defaultValue={ALL}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="returned">Returned</SelectItem>
              <SelectItem value="partial">Partial</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="w-40">
          <Label className="mb-1.5 block text-xs">Pending amount</Label>
          <Select
            onValueChange={(v) => updateFilter({ pendingOnly: v === ALL ? undefined : true })}
            defaultValue={initialPendingOnly ? "pending" : ALL}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All</SelectItem>
              <SelectItem value="pending">Pending only</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Invoice</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Billed by</TableHead>
            <TableHead>Payment</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Total</TableHead>
            <TableHead></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {!isPending && invoices.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="text-center text-muted-foreground">
                No invoices found.
              </TableCell>
            </TableRow>
          )}
          {groups.map((group) =>
            group.bills.length === 1 ? (
              <BillRow key={group.key} inv={group.bills[0]} canEdit={canEdit} onReturn={handleReturn} />
            ) : (
              <CheckoutRows
                key={group.key}
                group={group}
                expanded={expanded.has(group.key)}
                onToggle={() => toggle(group.key)}
                canEdit={canEdit}
                onReturn={handleReturn}
              />
            ),
          )}
        </TableBody>
      </Table>
      <PaginationControls page={page} pageSize={PAGE_SIZE} total={count} onPageChange={setPage} />
    </div>
  );
}
