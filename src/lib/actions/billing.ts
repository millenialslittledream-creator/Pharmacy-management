"use server";

import { revalidatePath, updateTag } from "next/cache";
import { after } from "next/server";
import { requireOrgId } from "@/lib/actions/require-org";
import { sanitizeSearchTerm } from "@/lib/search";
import { sendWhatsAppMessage } from "@/lib/whatsapp";
import { generateInvoicePdf } from "@/lib/invoice-pdf";
import { combinedBillFor, generateCombinedBillPdf } from "@/lib/combined-bill-pdf";
import type { Database } from "@/lib/supabase/types";
import { run } from "@/lib/action-result";

type PaymentMode = Database["public"]["Enums"]["payment_mode"];

export async function listAvailableBatches(medicineId: string) {
  const { supabase } = await requireOrgId();
  const { data, error } = await supabase
    .from("medicine_batches")
    .select("id, batch_no, expiry_date, sale_rate, qty_in_stock")
    .eq("medicine_id", medicineId)
    .gt("qty_in_stock", 0)
    .order("expiry_date", { ascending: true });

  if (error) throw error;
  return data;
}

export async function searchCustomers(query: string) {
  const { supabase } = await requireOrgId();
  const term = sanitizeSearchTerm(query);
  if (!term) return [];

  const { data, error } = await supabase
    .from("customers")
    .select("id, name, phone")
    .or(`name.ilike.%${term}%,phone.ilike.%${term}%`)
    .order("name")
    .limit(10);

  if (error) throw error;
  return data;
}

async function createQuickCustomerImpl(name: string, phone?: string) {
  const { supabase, orgId } = await requireOrgId();

  if (phone) {
    const { data: existing } = await supabase
      .from("customers")
      .select("id, name, phone")
      .eq("org_id", orgId)
      .eq("phone", phone)
      .maybeSingle();
    if (existing) return existing;
  }

  const { data, error } = await supabase
    .from("customers")
    .insert({ org_id: orgId, name, phone })
    .select("id, name, phone")
    .single();

  if (error) throw error;
  return data;
}

export type InvoiceLineInput = {
  medicine_batch_id: string;
  qty: number;
  unit_rate: number;
  discount_pct?: number;
  prescribing_doctor?: string;
  prescription_ref?: string;
};

export type InvoiceChargeInput = { name: string; amount: number };

export type CheckoutBill = {
  id: string;
  invoice_no: string;
  kind: "medicine" | "other";
  grand_total: number;
  amount_paid: number;
  status: Database["public"]["Enums"]["invoice_status"];
  is_pending: boolean | null;
};

export async function getInvoiceDetail(invoiceId: string) {
  const { supabase } = await requireOrgId();

  const { data: invoice, error: invoiceError } = await supabase
    .from("invoices")
    .select(
      "id, invoice_no, created_at, payment_mode, status, grand_total, discount_total, taxable_value, cgst_total, sgst_total, charges_total, kind, checkout_id, is_free, edited_at, amount_paid, payment_due_at, is_pending, customers(name, phone), organizations(name, gstin, address, phone), biller:profiles!invoices_created_by_fkey(full_name), editor:profiles!invoices_edited_by_fkey(full_name)",
    )
    .eq("id", invoiceId)
    .single();
  if (invoiceError) throw invoiceError;

  const { data: items, error: itemsError } = await supabase
    .from("invoice_items")
    .select(
      "id, medicine_batch_id, qty, unit_rate, discount_pct, line_total, tax_rate, tax_amount, medicine_batches(batch_no, expiry_date, medicines(name, unit, hsn_code))",
    )
    .eq("invoice_id", invoiceId);
  if (itemsError) throw itemsError;

  const { data: charges, error: chargesError } = await supabase
    .from("invoice_charges")
    .select("id, name, amount")
    .eq("invoice_id", invoiceId)
    .order("created_at");
  if (chargesError) throw chargesError;

  // The other bill(s) created in the same checkout (medicine bill + other bill).
  let siblings: CheckoutBill[] = [];
  if (invoice.checkout_id) {
    const { data, error: siblingsError } = await supabase
      .from("invoices")
      .select("id, invoice_no, kind, grand_total, amount_paid, status, is_pending")
      .eq("checkout_id", invoice.checkout_id)
      .order("kind");
    if (siblingsError) throw siblingsError;
    siblings = data as CheckoutBill[];
  }

  // Edits are recorded once per checkout, so show them on either of its bills.
  const { data: history, error: historyError } = await supabase
    .from("invoice_edits")
    .select("id, created_at, changes, editor:profiles(full_name)")
    .in("invoice_id", siblings.length > 0 ? siblings.map((b) => b.id) : [invoiceId])
    .order("created_at", { ascending: false });
  if (historyError) throw historyError;

  return { invoice, items, charges, siblings, history };
}

/** The bills printed together: every live bill of the checkout, or a returned bill on its own. */
export async function getCheckoutBills(invoiceId: string) {
  const first = await getInvoiceDetail(invoiceId);
  if (first.invoice.status === "returned") return [first];
  const others = first.siblings.filter((s) => s.id !== invoiceId && s.status !== "returned");
  const rest = await Promise.all(others.map((s) => getInvoiceDetail(s.id)));
  // "medicine" sorts before "other", so the medicine bill leads.
  return [first, ...rest].sort((a, b) => a.invoice.kind.localeCompare(b.invoice.kind));
}

export async function getInvoiceForEdit(invoiceId: string) {
  const { role } = await requireOrgId();
  if (role !== "ceo" && role !== "pharmacist") throw new Error("Not authorized to edit invoices");

  const { invoice, items, charges, siblings } = await getInvoiceDetail(invoiceId);
  if (invoice.status === "returned") throw new Error("Cannot edit a returned invoice");

  // The editor shows the medicine items together with the charges of the
  // checkout's other bill; saving re-splits them into the two bills.
  let editCharges = charges;
  if (invoice.kind === "medicine") {
    const other = siblings.find((b) => b.kind === "other" && b.status !== "returned");
    if (other) {
      const { supabase } = await requireOrgId();
      const { data, error } = await supabase
        .from("invoice_charges")
        .select("id, name, amount")
        .eq("invoice_id", other.id)
        .order("created_at");
      if (error) throw error;
      editCharges = data;
    }
  }

  return { invoice, items, charges: editCharges, siblings };
}

function generateInvoiceNo(prefix: string) {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${Date.now()}-${rand}`;
}

async function submitInvoiceImpl(input: {
  customerId?: string;
  paymentMode: PaymentMode;
  discountTotal: number;
  items: InvoiceLineInput[];
  charges?: InvoiceChargeInput[];
  isFree?: boolean;
  amountPaid?: number;
  paymentDueAt?: string;
}) {
  const { supabase, orgId, invoicePrefix } = await requireOrgId();

  const { data, error } = await supabase.rpc("create_checkout", {
    p_org_id: orgId,
    p_invoice_no: generateInvoiceNo(invoicePrefix),
    p_customer_id: input.customerId ?? null,
    p_payment_mode: input.paymentMode,
    p_discount_total: input.discountTotal,
    p_items: input.items.map((item) => ({
      medicine_batch_id: item.medicine_batch_id,
      qty: item.qty,
      unit_rate: item.unit_rate,
      discount_pct: item.discount_pct ?? 0,
      prescribing_doctor: item.prescribing_doctor || null,
      prescription_ref: item.prescription_ref || null,
    })),
    p_is_free: input.isFree ?? false,
    p_amount_paid: input.amountPaid,
    p_payment_due_at: input.paymentDueAt || undefined,
    p_charges: input.isFree ? undefined : (input.charges ?? []),
  });

  if (error) throw error;
  revalidatePath("/billing");
  revalidatePath("/inventory");
  updateTag(`dashboard-${orgId}`);

  if (input.customerId) {
    after(() => notifyInvoiceByWhatsApp(orgId, input.customerId!, data));
  }

  return data;
}

async function notifyInvoiceByWhatsApp(orgId: string, customerId: string, invoiceId: string) {
  const { supabase } = await requireOrgId();

  const { data: org } = await supabase
    .from("organizations")
    .select("name, gstin, address, phone, whatsapp_enabled")
    .eq("id", orgId)
    .single();
  if (!org?.whatsapp_enabled) return;

  const { data: customer } = await supabase
    .from("customers")
    .select("name, phone")
    .eq("id", customerId)
    .single();
  if (!customer?.phone) return;

  // Normally one PDF per bill, so a two-bill checkout sends both. A combined-bill
  // organization sends one PDF for the whole checkout.
  const combined = combinedBillFor(orgId);
  const checkout = await getCheckoutBills(invoiceId);
  const documents = combined ? [checkout] : checkout.map((bill) => [bill]);

  for (const bills of documents) {
    const { invoice, items, charges } = bills[0];
    const biller = invoice.biller as unknown as { full_name: string } | null;
    const pdfBuffer = combined
      ? await generateCombinedBillPdf(bills, combined.title)
      : await generateInvoicePdf(invoice, items, org, customer, biller?.full_name ?? null, charges);

    const label = !combined && invoice.kind === "other" ? "other-charges bill" : "bill";
    const grandTotal = bills.reduce((sum, b) => sum + b.invoice.grand_total, 0);
    const amountPaid = bills.reduce((sum, b) => sum + b.invoice.amount_paid, 0);
    const pendingAmount = grandTotal - amountPaid;
    const billLine = invoice.is_free
      ? `${org.name}: Your free bill ${invoice.invoice_no} is ready. Thank you!`
      : pendingAmount > 0.005
        ? `${org.name}: Your ${label} ${invoice.invoice_no} for ₹${grandTotal.toFixed(2)} is ready. You paid ₹${amountPaid.toFixed(2)} — ₹${pendingAmount.toFixed(2)} pending${invoice.payment_due_at ? ` by ${new Date(invoice.payment_due_at).toLocaleDateString()}` : ""}.`
        : `${org.name}: Your ${label} ${invoice.invoice_no} for ₹${grandTotal.toFixed(2)} is ready. Thank you for your purchase!`;

    await sendWhatsAppMessage(orgId, customer.phone, billLine, {
      buffer: pdfBuffer,
      fileName: `${invoice.invoice_no}.pdf`,
    });
  }
}

export type InvoiceFilters = {
  from?: string;
  to?: string;
  customerName?: string;
  medicineName?: string;
  paymentMode?: PaymentMode;
  status?: Database["public"]["Enums"]["invoice_status"];
  pendingOnly?: boolean;
};

const LIST_SELECT =
  "id, invoice_no, created_at, payment_mode, status, grand_total, discount_total, is_free, edited_at, amount_paid, payment_due_at, is_pending, kind, checkout_id, customers(name), biller:profiles!invoices_created_by_fkey(full_name), editor:profiles!invoices_edited_by_fkey(full_name)";

// Pulls in the other half of any checkout that was split across the page edge
// or hidden by a filter, so a two-bill checkout is always shown as a pair.
async function withCheckoutSiblings<T extends { id: string; checkout_id: string | null; created_at: string; kind: string }>(
  supabase: Awaited<ReturnType<typeof requireOrgId>>["supabase"],
  rows: T[],
): Promise<T[]> {
  const groupIds = Array.from(new Set(rows.map((r) => r.checkout_id).filter((g): g is string => Boolean(g))));
  if (groupIds.length === 0) return rows;
  const { data, error } = await supabase.from("invoices").select(LIST_SELECT).in("checkout_id", groupIds);
  if (error) throw error;
  const have = new Set(rows.map((r) => r.id));
  const merged = [...rows, ...((data ?? []) as unknown as T[]).filter((r) => !have.has(r.id))];
  return merged.sort(
    (a, b) => b.created_at.localeCompare(a.created_at) || a.kind.localeCompare(b.kind),
  );
}

export async function listInvoices(filters: InvoiceFilters, page = 1, pageSize = 20) {
  const { supabase } = await requireOrgId();

  // customerName is matched client-side against the joined relation, so when
  // it's set we pull a wider window and paginate the filtered result in memory.
  const hasNameFilter = Boolean(filters.customerName);

  // Searching by medicine: an inner join keeps only bills that contain it.
  const medicine = filters.medicineName ? sanitizeSearchTerm(filters.medicineName) : "";
  const select = medicine
    ? `${LIST_SELECT}, match:invoice_items!inner(medicine_batches!inner(medicines!inner(name, generic_name)))`
    : LIST_SELECT;

  let query = supabase
    .from("invoices")
    .select(select as typeof LIST_SELECT, { count: "exact" })
    .order("created_at", { ascending: false });

  if (medicine) {
    query = query.or(`name.ilike.%${medicine}%,generic_name.ilike.%${medicine}%`, {
      referencedTable: "match.medicine_batches.medicines",
    });
  }

  if (filters.from) query = query.gte("created_at", filters.from);
  if (filters.to) query = query.lte("created_at", filters.to);
  if (filters.paymentMode) query = query.eq("payment_mode", filters.paymentMode);
  if (filters.status) query = query.eq("status", filters.status);
  if (filters.pendingOnly) query = query.eq("is_pending", true);

  if (hasNameFilter) {
    const { data, error } = await query.limit(500);
    if (error) throw error;
    const needle = filters.customerName!.toLowerCase();
    const filtered = data.filter((inv) =>
      (inv.customers as unknown as { name: string } | null)?.name
        ?.toLowerCase()
        .includes(needle),
    );
    const from = (page - 1) * pageSize;
    return {
      data: await withCheckoutSiblings(supabase, filtered.slice(from, from + pageSize)),
      count: filtered.length,
    };
  }

  const from = (page - 1) * pageSize;
  const { data, error, count } = await query.range(from, from + pageSize - 1);
  if (error) throw error;
  return { data: await withCheckoutSiblings(supabase, data), count: count ?? 0 };
}

async function returnInvoiceImpl(invoiceId: string) {
  const { supabase, orgId } = await requireOrgId();
  const { error } = await supabase.rpc("return_invoice", { p_invoice_id: invoiceId });
  if (error) throw error;
  revalidatePath("/billing");
  revalidatePath("/inventory");
  updateTag(`dashboard-${orgId}`);
}

async function recordPaymentImpl(invoiceId: string, amount: number, method: PaymentMode) {
  const { supabase, orgId } = await requireOrgId();
  const { error } = await supabase.rpc("record_payment", {
    p_invoice_id: invoiceId,
    p_amount: amount,
    p_method: method,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/billing");
  revalidatePath(`/billing/${invoiceId}`);
  revalidatePath("/customers");
  updateTag(`dashboard-${orgId}`);
}


export async function createQuickCustomer(...args: Parameters<typeof createQuickCustomerImpl>) {
  return run(() => createQuickCustomerImpl(...args));
}

export async function submitInvoice(...args: Parameters<typeof submitInvoiceImpl>) {
  return run(() => submitInvoiceImpl(...args));
}

export async function returnInvoice(...args: Parameters<typeof returnInvoiceImpl>) {
  return run(() => returnInvoiceImpl(...args));
}

export async function recordPayment(...args: Parameters<typeof recordPaymentImpl>) {
  return run(() => recordPaymentImpl(...args));
}

// Everything the Edit screen can change, saved in one database transaction.
async function saveCheckoutImpl(
  invoiceId: string,
  input: {
    items?: InvoiceLineInput[];
    discountTotal?: number;
    charges: InvoiceChargeInput[];
    paymentMode: PaymentMode;
    customerId?: string;
    totalReceived?: number;
    receivedNow: number;
    receivedMethod: PaymentMode;
  },
) {
  const { supabase, orgId, role } = await requireOrgId();
  if (role !== "ceo" && role !== "pharmacist") throw new Error("Not authorized to edit invoices");

  const { error } = await supabase.rpc("save_checkout", {
    p_invoice_id: invoiceId,
    p_items: input.items?.map((item) => ({
      medicine_batch_id: item.medicine_batch_id,
      qty: item.qty,
      unit_rate: item.unit_rate,
      discount_pct: item.discount_pct ?? 0,
      prescribing_doctor: item.prescribing_doctor || null,
      prescription_ref: item.prescription_ref || null,
    })),
    p_discount_total: input.discountTotal ?? 0,
    p_charges: input.charges,
    p_payment_mode: input.paymentMode,
    p_customer_id: input.customerId,
    p_total_received: input.totalReceived,
    p_received_now: input.receivedNow,
    p_received_method: input.receivedMethod,
  });
  if (error) throw error;

  revalidatePath("/billing");
  revalidatePath(`/billing/${invoiceId}`);
  revalidatePath("/inventory");
  revalidatePath("/customers");
  updateTag(`dashboard-${orgId}`);
}

export async function saveCheckout(...args: Parameters<typeof saveCheckoutImpl>) {
  return run(() => saveCheckoutImpl(...args));
}
