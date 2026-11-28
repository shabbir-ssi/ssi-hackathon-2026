import type { PackCheck, Role } from "./types";

/** Role and check builders the packs share, defined once. */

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
  customer: role("customer", "Customer", /customer|client|account_name|buyer/i),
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

/**
 * The modified z-score on one role's column. With `groupRole` mapped, each value is scored against its own
 * group's values (a unit price against the same product's prices); without it, against the whole column.
 */
export const outlierCheck = (title: string, valueRole: string, groupRole?: string): PackCheck => ({
  title,
  tool: "modified_z",
  needs: [valueRole],
  args: (c) => {
    const group = groupRole ? c.map[groupRole] : undefined;
    return { table: table(c), column: c.map[valueRole], ...(group ? { group } : {}) };
  },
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
