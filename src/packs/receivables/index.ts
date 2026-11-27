import type { Cell } from "@/engine/dataset/types";
import { ofRole, outlierCheck, role, ROLES, ruleCheck } from "../common";
import { DAY_MS, isNumber, percent, ratio, sumAt, toTime, values } from "../measures";
import type { PackContext, Pack } from "../types";

/** Accounts receivable: customer invoices, with an open balance per invoice. */

/** Open amount per row: the balance column if present, else amount (unpaid invoices only carry a balance). */
function outstanding(c: PackContext): number[] {
  const balance = values(c, "balance");
  const amount = values(c, "amount");
  return Array.from({ length: c.table.rows }, (_, r) => {
    const v: Cell = c.map.balance ? (balance[r] ?? null) : (amount[r] ?? null);
    return isNumber(v) ? v : 0;
  });
}

const daysPastDue = (c: PackContext) =>
  values(c, "due_date").map((d) => Math.floor((toTime(c.asOf) - toTime(d)) / DAY_MS));

const BUCKETS: [string, (days: number) => boolean][] = [
  ["0-30", (d) => d <= 30],
  ["31-60", (d) => d > 30 && d <= 60],
  ["61-90", (d) => d > 60 && d <= 90],
  ["90+", (d) => d > 90],
];

function aging(c: PackContext): Record<string, number> {
  const open = outstanding(c);
  const late = daysPastDue(c);
  return Object.fromEntries(
    BUCKETS.map(([name, test]) => [
      name,
      open.reduce((acc, v, r) => acc + (Number.isFinite(late[r]) && test(late[r] ?? 0) ? v : 0), 0),
    ]),
  );
}

function dso(c: PackContext): number | null {
  const times = values(c, "invoice_date").map(toTime).filter(Number.isFinite);
  if (times.length === 0) return null;
  const days = (Math.max(...times) - Math.min(...times)) / DAY_MS + 1;
  const revenue = sumAt(
    c,
    "amount",
    Array.from({ length: c.table.rows }, (_, r) => r),
  );
  const share = ratio(
    outstanding(c).reduce((a, b) => a + b, 0),
    revenue,
  );
  return share === null ? null : share * days;
}

export const receivables: Pack = {
  id: "receivables",
  label: "Accounts receivable",
  rowType: "transaction; snapshot",
  roles: [
    ofRole("invoice", "Invoice number", ROLES.invoice, { required: true }),
    ofRole("customer", "Customer", ROLES.customer, { required: true }),
    ROLES.invoiceDate,
    ofRole("due_date", "Due date", ROLES.dueDate, { required: true }),
    ROLES.amount,
    role("balance", "Open balance", /balance|outstanding|open_amount|amount_due/i, { type: "number" }),
    role("customer_since", "Customer since", /customer_since|customer_created|onboarded|account_opened/i, {
      type: "date",
    }),
    role("credit", "Credit note amount", /credit_note|credit_amount|^credit$/i, { type: "number" }),
  ],
  checks: [
    ruleCheck("Invoice dated before the customer existed", ["invoice_date", "customer_since"], (m) => ({
      kind: "compare",
      left: m.invoice_date,
      op: ">=",
      right: m.customer_since,
    })),
    ruleCheck("Negative or zero invoices", ["amount"], (m) => ({
      kind: "compare_value",
      column: m.amount,
      op: ">",
      value: 0,
    })),
    outlierCheck("Credit-note spikes", "credit"),
  ],
  metrics: [
    {
      id: "aging",
      label: "Aging buckets",
      formula: "open balance by days past due: 0–30, 31–60, 61–90, 90+",
      needs: ["due_date"],
      compute: aging,
    },
    {
      id: "dso",
      label: "DSO",
      formula: "open AR ÷ revenue × days in the period",
      needs: ["invoice_date", "amount"],
      compute: dso,
    },
    {
      id: "overdue_pct",
      label: "Overdue",
      formula: "open balance past its due date ÷ all open balance × 100",
      needs: ["due_date"],
      compute: (c) => {
        const open = outstanding(c);
        const late = daysPastDue(c);
        return percent(
          open.reduce((acc, v, r) => acc + ((late[r] ?? 0) > 0 ? v : 0), 0),
          open.reduce((a, b) => a + b, 0),
        );
      },
    },
  ],
  questions: [
    "How much is more than 90 days overdue?",
    "What is our DSO?",
    "Which customers owe the most?",
    "What share of open balance is overdue?",
    "Are there invoices with zero or negative amounts?",
  ],
};
