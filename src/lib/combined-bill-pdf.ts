import PDFDocument from "pdfkit";
import type { getInvoiceDetail } from "@/lib/actions/billing";
import { formatMonthYear } from "@/lib/dates";

// Organizations that print one combined bill (medicines + other charges on the
// same page) instead of a separate PDF per bill. `title` overrides the saved
// organization name on the printed bill.
const COMBINED_BILL_ORGS: Record<string, { title?: string }> = {
  // Harihara Medicals (client)
  "eb945375-d589-4d11-abe8-27234829ef8f": {
    title: "Harihara General and Diabetic Healthcare Clinic and Medicals",
  },
};

export function combinedBillFor(orgId: string): { title?: string } | null {
  return COMBINED_BILL_ORGS[orgId] ?? null;
}

export type CheckoutBillDetail = Awaited<ReturnType<typeof getInvoiceDetail>>;

const INK = "#111827";
const MUTED = "#475569";
const RULE = "#e2e8f0";
const SECTION_RULE = "#cbd5e1";
const STRONG_RULE = "#1e293b";
const SHADE = "#f8fafc";
const REGULAR = "Times-Roman";
const BOLD = "Times-Bold";
const LEFT = 51;
const RIGHT = 544;
const TOP = 52;
const BOTTOM = 780;
const ROW = 21.5;

const money = (n: number) => n.toFixed(2);

// India time, whatever the server's time zone is. The built-in PDF fonts can't
// draw the narrow no-break space some runtimes put before AM/PM.
const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "Asia/Kolkata" }).replace(/\u202f/g, " ");

type Column = { label: string; x: number; width: number; align: "left" | "center" | "right" };
type Part = [label: string, value: string];

export async function generateCombinedBillPdf(bills: CheckoutBillDetail[], title?: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  const main = bills[0].invoice;
  const org = main.organizations as unknown as {
    name: string;
    gstin: string | null;
    address: string | null;
    phone: string | null;
  } | null;
  const customer = main.customers as unknown as { name: string; phone: string | null } | null;
  const biller = main.biller as unknown as { full_name: string } | null;
  const heading = title ?? org?.name ?? "Invoice";

  const items = bills.flatMap((b) => b.items);
  const charges = bills.flatMap((b) => b.charges);
  const sum = (pick: (i: CheckoutBillDetail["invoice"]) => number) => bills.reduce((s, b) => s + pick(b.invoice), 0);
  const grand = sum((i) => i.grand_total);
  const received = sum((i) => i.amount_paid);
  const pending = grand - received > 0.005 ? grand - received : 0;
  const isFree = bills.every((b) => b.invoice.is_free);
  const isReturned = bills.every((b) => b.invoice.status === "returned");
  const status = isReturned ? "Returned" : isFree ? "Free" : pending > 0 ? "Pending" : "Paid";
  const mode = Array.from(new Set(bills.map((b) => b.invoice.payment_mode.toUpperCase()))).join(" / ");

  // "INV2026-123-AB12 / AB12-O": the second number is shortened when it only adds a suffix.
  const first = main.invoice_no;
  const shortRef = (no: string) => (no.startsWith(`${first}-`) ? no.slice(first.lastIndexOf("-") + 1) : no);
  const refs = bills.map((b, i) => (i === 0 ? first : shortRef(b.invoice.invoice_no))).join(" / ");
  const refOf = (kind: string) => (bills.find((b) => b.invoice.kind === kind) ?? bills[0]).invoice.invoice_no;

  let y = TOP;

  const rule = (color: string, width = 1) => {
    doc.moveTo(LEFT, y).lineTo(RIGHT, y).strokeColor(color).lineWidth(width).stroke();
  };
  const newPageIfNeeded = (height: number) => {
    if (y + height <= BOTTOM) return false;
    doc.addPage();
    y = TOP;
    return true;
  };

  // Header
  doc.fillColor(INK).font(BOLD).fontSize(17).text(heading, LEFT, y, { width: RIGHT - LEFT });
  y = doc.y + 6;
  const address = org?.address?.replace(/,(?=\S)/g, ", ");
  const contact = [address, org?.phone, org?.gstin ? `GSTIN: ${org.gstin}` : null].filter(Boolean).join("  ·  ");
  if (contact) {
    doc.fillColor(MUTED).font(REGULAR).fontSize(9.9).text(contact, LEFT, y, { width: RIGHT - LEFT });
    y = doc.y + 12;
  }

  // Bill details: who on the left, when and how on the right
  const leftRows: Part[] = [];
  if (customer) leftRows.push(["Billed to: ", `${customer.name}${customer.phone ? ` (${customer.phone})` : ""}`]);
  if (biller?.full_name) leftRows.push(["Billed by: ", biller.full_name]);
  leftRows.push([bills.length > 1 ? "Invoice Refs: " : "Invoice Ref: ", refs]);

  const rightRows: Part[][] = [[["Date: ", dateTime(main.created_at)]]];
  const edited = bills
    .map((b) => b.invoice)
    .filter((i) => i.edited_at)
    .sort((a, b) => b.edited_at!.localeCompare(a.edited_at!))[0];
  if (edited) {
    const editor = edited.editor as unknown as { full_name: string } | null;
    rightRows.push([["Edited by: ", `${editor?.full_name ?? "—"} on ${dateTime(edited.edited_at!)}`]]);
  }
  rightRows.push([["Payment Mode: ", `${mode}  ·  `], ["Status: ", status]]);

  doc.fontSize(10).fillColor(INK);
  for (let i = 0; i < Math.max(leftRows.length, rightRows.length); i++) {
    let rightStart = RIGHT;
    const parts = rightRows[i];
    if (parts) {
      const widths = parts.map(([label, value]) => {
        const labelWidth = doc.font(BOLD).widthOfString(label);
        return [labelWidth, doc.font(REGULAR).widthOfString(value)];
      });
      rightStart = RIGHT - widths.reduce((s, [a, b]) => s + a + b, 0);
      let x = rightStart;
      parts.forEach(([label, value], p) => {
        doc.font(BOLD).text(label, x, y, { lineBreak: false });
        doc.font(REGULAR).text(value, x + widths[p][0], y, { lineBreak: false });
        x += widths[p][0] + widths[p][1];
      });
    }
    let height = 18;
    const row = leftRows[i];
    if (row) {
      const labelWidth = doc.font(BOLD).widthOfString(row[0]);
      doc.text(row[0], LEFT, y, { lineBreak: false });
      const width = (parts ? rightStart - 10 : RIGHT) - LEFT - labelWidth;
      doc.font(REGULAR).text(row[1], LEFT + labelWidth, y, { width });
      height = Math.max(height, doc.y - y + 7);
    }
    y += height;
  }
  y += 2;
  rule(STRONG_RULE, 1.2);
  y += 22;

  // A titled table that repeats its column headings on every page it spans.
  const table = (name: string, columns: Column[], rows: string[][]) => {
    const headings = () => {
      rule(STRONG_RULE);
      doc.rect(LEFT, y + 0.5, RIGHT - LEFT, ROW).fill(SHADE);
      doc.fillColor(INK).font(BOLD).fontSize(8.5);
      columns.forEach((c) => doc.text(c.label, c.x, y + 7, { width: c.width, align: c.align }));
      y += ROW + 0.5;
      rule(STRONG_RULE);
    };
    newPageIfNeeded(30 + ROW * 2);
    doc.fillColor(INK).font(BOLD).fontSize(12).text(name, LEFT, y, { width: RIGHT - LEFT });
    y = doc.y + 5;
    rule(SECTION_RULE);
    y += 7;
    headings();
    rows.forEach((cells) => {
      doc.font(REGULAR).fontSize(9);
      // grow the row when a long name or batch number wraps
      const height = Math.max(ROW, ...cells.map((cell, i) => doc.heightOfString(cell, { width: columns[i].width }) + 11));
      if (newPageIfNeeded(height)) headings();
      doc.fillColor(INK).font(REGULAR).fontSize(9);
      cells.forEach((cell, i) =>
        doc.text(cell, columns[i].x, y + 6.5, { width: columns[i].width, align: columns[i].align }),
      );
      y += height;
      rule(RULE);
    });
    y += 20;
  };

  if (items.length > 0) {
    const batches = items.map(
      (item) =>
        item.medicine_batches as unknown as {
          batch_no: string;
          expiry_date: string | null;
          medicines: { name: string } | null;
        } | null,
    );
    const hasLineDiscount = items.some((i) => i.discount_pct > 0);
    const hasTax = items.some((i) => i.tax_amount > 0);

    // Number columns are laid out from the right edge; the name takes what's left.
    let edge = RIGHT - 3;
    const take = (label: string, width: number, align: Column["align"] = "right"): Column => {
      edge -= width;
      return { label, x: edge, width, align };
    };
    const total = take("TOTAL", 46);
    const tax = hasTax ? take("TAX", 48) : null;
    const taxable = take("TAXABLE", 52);
    const disc = hasLineDiscount ? take("DISC%", 34) : null;
    const rate = take("RATE", 46);
    const qty = take("QTY", 30, "center");
    const expiry = take("EXPIRY", 47, "center");
    const batch = take("BATCH NO", 84, "left");
    const sno: Column = { label: "S.NO", x: LEFT + 3, width: 28, align: "left" };
    const medicine: Column = { label: "MEDICINE", x: LEFT + 32, width: edge - LEFT - 36, align: "left" };

    const columns = [sno, medicine, batch, expiry, qty, rate, disc, taxable, tax, total];
    const rows = items.map((item, i) => [
      String(i + 1),
      batches[i]?.medicines?.name ?? "—",
      batches[i]?.batch_no ?? "—",
      formatMonthYear(batches[i]?.expiry_date),
      String(item.qty),
      money(item.unit_rate),
      disc ? String(item.discount_pct) : null,
      money(item.line_total),
      tax ? money(item.tax_amount) : null,
      money(item.line_total + item.tax_amount),
    ]);
    table(
      `MEDICINES (${refOf("medicine")})`,
      columns.filter((c): c is Column => c !== null),
      rows.map((cells) => cells.filter((c): c is string => c !== null)),
    );
  }

  if (charges.length > 0) {
    table(
      `OTHER CHARGES (${refOf("other")})`,
      [
        { label: "S.NO", x: LEFT + 3, width: 28, align: "left" },
        { label: "CHARGES", x: LEFT + 32, width: 350, align: "left" },
        { label: "AMOUNT", x: RIGHT - 83, width: 80, align: "right" },
      ],
      charges.map((c, i) => [String(i + 1), c.name, money(c.amount)]),
    );
  }

  // Totals
  type Style = "plain" | "grand" | "strong";
  const totals: [label: string, value: string, style: Style][] = [];
  const chargesTotal = charges.reduce((s, c) => s + c.amount, 0);
  if (items.length > 0) {
    const taxable = sum((i) => i.taxable_value);
    const cgst = sum((i) => i.cgst_total);
    const sgst = sum((i) => i.sgst_total);
    const discount = sum((i) => i.discount_total);
    if (cgst > 0 || sgst > 0 || discount > 0) {
      totals.push(["Medicines Taxable Value", money(taxable), "plain"]);
      if (cgst > 0 || sgst > 0) totals.push(["CGST", money(cgst), "plain"], ["SGST", money(sgst), "plain"]);
      if (discount > 0) totals.push(["Discount", `-${money(discount)}`, "plain"]);
      totals.push(["Medicines Total", money(grand - chargesTotal), "plain"]);
    } else {
      totals.push(["Medicines Taxable Value / Total", money(grand - chargesTotal), "plain"]);
    }
  }
  if (charges.length > 0) totals.push(["Other Charges Total", money(chargesTotal), "plain"]);
  totals.push([items.length > 0 && charges.length > 0 ? "Combined Grand Total" : "Grand Total", money(grand), "grand"]);
  if (!isFree && !isReturned) {
    totals.push([`Received (${mode})`, money(received), "plain"]);
    if (pending > 0) totals.push(["Pending", money(pending), "strong"]);
  }

  y -= 12;
  newPageIfNeeded(totals.length * ROW + 8);
  totals.forEach(([label, value, style]) => {
    const isGrand = style === "grand";
    if (isGrand) {
      rule(STRONG_RULE);
      doc.rect(LEFT, y + 0.5, RIGHT - LEFT, 25).fill(SHADE);
    }
    doc
      .fillColor(style === "plain" ? MUTED : INK)
      .font(style === "plain" ? REGULAR : BOLD)
      .fontSize(isGrand ? 11.5 : 10);
    const textY = y + (isGrand ? 7.5 : 6);
    doc.text(label, LEFT + 3, textY, { lineBreak: false });
    doc.fillColor(INK).text(value, RIGHT - 123, textY, { width: 120, align: "right" });
    y += isGrand ? 25.5 : ROW;
    if (isGrand) rule(STRONG_RULE);
  });

  // Footer on every page. Writing inside the bottom margin would otherwise start a new page.
  const { count } = doc.bufferedPageRange();
  for (let page = 0; page < count; page++) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0;
    doc.fillColor("#64748b").font(REGULAR).fontSize(8);
    doc.text(heading, LEFT, 805, { lineBreak: false });
    doc.text(`Page ${page + 1} of ${count}`, RIGHT - 100, 805, { width: 100, align: "right", lineBreak: false });
  }

  doc.end();
  return done;
}
