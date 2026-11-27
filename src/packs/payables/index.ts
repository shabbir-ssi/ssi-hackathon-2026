import { benfordCheck, ofRole, role, ROLES } from "../common";
import { average, daysBetween, distinct, percent, rowsWhere, total, totalsBy } from "../measures";
import type { Pack } from "../types";

/** Accounts payable: supplier invoices and payments. */
export const payables: Pack = {
  id: "payables",
  label: "Accounts payable",
  rowType: "transaction; entity list",
  roles: [
    ofRole("invoice", "Invoice number", ROLES.invoice, { required: true }),
    ROLES.vendor,
    ROLES.invoiceDate,
    ROLES.amount,
    role("paid_date", "Payment date", /paid_date|payment_date|paid_on|date_paid/i, { type: "date" }),
    ROLES.category,
    role("po", "Purchase order", /(^|_)po(_|$)|purchase_order/i),
    role("receipt", "Goods receipt", /receipt|grn|goods_received/i),
  ],
  checks: [
    {
      title: "Duplicate payments (same invoice, vendor and amount within 30 days)",
      tool: "key_uniqueness",
      needs: ["invoice", "vendor", "amount", "invoice_date"],
      args: (c) => ({
        table: c.table.id,
        columns: [c.map.invoice, c.map.vendor, c.map.amount],
        normalise: true,
        within: { column: c.map.invoice_date, days: 30 },
      }),
    },
    {
      title: "Duplicate vendors (one supplier spelt several ways)",
      tool: "category_variants",
      needs: ["vendor"],
      args: (c) => ({ table: c.table.id, column: c.map.vendor, entity: true }),
    },
    benfordCheck("amount"),
  ],
  metrics: [
    {
      id: "total_spend",
      label: "Total spend",
      formula: "Σ amount",
      needs: ["amount"],
      compute: (c) => total(c, "amount"),
    },
    {
      id: "invoices",
      label: "Invoices",
      formula: "count of distinct invoice numbers",
      needs: ["invoice"],
      compute: (c) => distinct(c, "invoice"),
    },
    {
      id: "vendors",
      label: "Vendors",
      formula: "count of distinct vendors",
      needs: ["vendor"],
      compute: (c) => distinct(c, "vendor"),
    },
    {
      id: "days_to_pay",
      label: "Average days to pay",
      formula: "mean(payment date − invoice date) over paid invoices",
      needs: ["invoice_date", "paid_date"],
      compute: (c) => average(daysBetween(c, "invoice_date", "paid_date")),
    },
    {
      id: "three_way_match_pct",
      label: "Three-way-match coverage",
      formula: "invoices with both a PO and a receipt ÷ all invoices × 100",
      needs: ["po", "receipt"],
      compute: (c) => {
        const receipts = new Set(rowsWhere(c, "receipt", (v) => v !== null && v !== ""));
        return percent(
          rowsWhere(c, "po", (v) => v !== null && v !== "").filter((r) => receipts.has(r)).length,
          c.table.rows,
        );
      },
    },
    {
      id: "spend_by_vendor",
      label: "Spend by vendor",
      formula: "Σ amount per vendor",
      needs: ["vendor", "amount"],
      compute: (c) => totalsBy(c, "vendor", "amount"),
    },
  ],
  questions: [
    "Who are our top 10 vendors by spend?",
    "Are there any duplicate payments?",
    "How long do we take to pay on average?",
    "What share of invoices have a PO and a receipt?",
    "How has monthly spend changed this year?",
  ],
};
