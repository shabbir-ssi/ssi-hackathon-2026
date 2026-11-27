import type { PackCheck, Role } from "./types";

/** Roles and checks several packs share, defined once. */

export const role = (id: string, label: string, names: RegExp, extra: Partial<Role> = {}): Role => ({
  id,
  label,
  names,
  ...extra,
});

export const ROLES = {
  // Open or due amounts are balances, not the invoice amount.
  amount: role(
    "amount",
    "Amount",
    /^(?!.*(due|open|outstanding|balance|paid)).*(^|_)(amount|total|value|net|gross)(_|$)/i,
    {
      type: "number",
      required: true,
    },
  ),
  invoice: role("invoice", "Invoice number", /invoice_?(no|num|number|id)?$|^bill_?(no|id)$/i),
  invoiceDate: role("invoice_date", "Invoice date", /invoice_date|bill_date|^date$/i, {
    type: "date",
    required: true,
  }),
  dueDate: role("due_date", "Due date", /due_date|^due$/i, { type: "date" }),
  customer: role("customer", "Customer", /customer|client|account_name|buyer/i),
  vendor: role("vendor", "Vendor", /vendor|supplier|payee|creditor/i, { required: true }),
  category: role("category", "Category", /category|expense_type|cost_type|^gl_?code$/i),
} as const;

export const ofRole = (id: string, label: string, base: Role, extra: Partial<Role> = {}): Role => ({
  ...base,
  id,
  label,
  ...extra,
});

const table = (c: { table: { id: string } }) => c.table.id;

export const benfordCheck = (amountRole: string): PackCheck => ({
  title: "First-digit (Benford) screen — common practice, not proof",
  tool: "benford",
  needs: [amountRole],
  args: (c) => ({ table: table(c), column: c.map[amountRole] }),
});

export const outlierCheck = (title: string, valueRole: string): PackCheck => ({
  title,
  tool: "modified_z",
  needs: [valueRole],
  args: (c) => ({ table: table(c), column: c.map[valueRole] }),
});

export const ruleCheck = (
  title: string,
  needs: string[],
  rule: (m: Record<string, string>) => Record<string, unknown>,
): PackCheck => ({
  title,
  tool: "cross_field_rule",
  needs,
  args: (c) => ({ table: table(c), rule: rule(c.map as Record<string, string>) }),
});

export const WEEKDAYS = [1, 2, 3, 4, 5];
