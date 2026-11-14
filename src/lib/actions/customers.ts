"use server";

import { revalidatePath } from "next/cache";
import { requireOrgId } from "@/lib/actions/require-org";
import { sanitizeSearchTerm } from "@/lib/search";
import { run } from "@/lib/action-result";

export async function listCustomers(query?: string, page = 1, pageSize = 20) {
  const { supabase } = await requireOrgId();

  let q = supabase
    .from("customers")
    .select("id, name, phone, address, age, gender, loyalty_points, outstanding_balance, created_at", {
      count: "exact",
    })
    .order("name");

  const term = query ? sanitizeSearchTerm(query) : "";
  if (term) {
    q = q.or(`name.ilike.%${term}%,phone.ilike.%${term}%`);
  }

  const from = (page - 1) * pageSize;
  const { data, error, count } = await q.range(from, from + pageSize - 1);
  if (error) throw error;
  return { data, count: count ?? 0 };
}

export type CreateCustomerInput = {
  name: string;
  phone?: string;
  address?: string;
  age?: number;
  gender?: string;
};

// Server actions accept arbitrary objects from the client; only these contact
// fields may ever be written (balances/points change through billing only).
function pickCustomerFields(input: Partial<CreateCustomerInput>) {
  const fields: Partial<CreateCustomerInput> = {};
  if (input.name !== undefined) fields.name = String(input.name).trim();
  if (input.phone !== undefined) fields.phone = String(input.phone);
  if (input.address !== undefined) fields.address = String(input.address);
  if (input.age !== undefined) fields.age = Number(input.age);
  if (input.gender !== undefined) fields.gender = String(input.gender);
  return fields;
}

async function createCustomerImpl(input: CreateCustomerInput) {
  const { supabase, orgId } = await requireOrgId();
  const { data, error } = await supabase
    .from("customers")
    .insert({ ...pickCustomerFields(input), name: String(input.name).trim(), org_id: orgId })
    .select("id")
    .single();

  if (error) throw error;
  revalidatePath("/customers");
  return data;
}

async function updateCustomerImpl(id: string, input: Partial<CreateCustomerInput>) {
  const { supabase } = await requireOrgId();
  const { error } = await supabase
    .from("customers")
    .update(pickCustomerFields(input))
    .eq("id", id);
  if (error) throw error;
  revalidatePath("/customers");
}

export async function getCustomerDetail(id: string) {
  const { supabase } = await requireOrgId();

  const { data: customer, error: customerError } = await supabase
    .from("customers")
    .select("*")
    .eq("id", id)
    .single();
  if (customerError) throw customerError;

  const { data: invoices, error: invoicesError } = await supabase
    .from("invoices")
    .select("id, invoice_no, created_at, payment_mode, status, grand_total, kind")
    .eq("customer_id", id)
    .order("created_at", { ascending: false });
  if (invoicesError) throw invoicesError;

  const { data: payments, error: paymentsError } = await supabase
    .from("payments")
    .select("id, amount, method, created_at")
    .eq("customer_id", id)
    .order("created_at", { ascending: false });
  if (paymentsError) throw paymentsError;

  return { customer, invoices, payments };
}

export async function createCustomer(...args: Parameters<typeof createCustomerImpl>) {
  return run(() => createCustomerImpl(...args));
}

export async function updateCustomer(...args: Parameters<typeof updateCustomerImpl>) {
  return run(() => updateCustomerImpl(...args));
}
