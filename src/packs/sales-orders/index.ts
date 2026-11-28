import { ofRole, outlierCheck, role, ROLES, ruleCheck, WEEKDAYS } from "../common";
import { distinct, percent, ratio, total, totalsBy, values } from "../measures";
import type { PackContext, Pack } from "../types";

/** Sales orders: one row per order line. */

const monthOf = (v: unknown) => (typeof v === "string" ? v.slice(0, 7) : null);

function revenueByMonth(c: PackContext): Map<string, number> {
  const months = values(c, "order_date").map(monthOf);
  const out = new Map<string, number>();
  values(c, "amount").forEach((v, r) => {
    const m = months[r];
    if (m && typeof v === "number") out.set(m, (out.get(m) ?? 0) + v);
  });
  return out;
}

/** Growth of the latest month against the month `lag` months earlier, found by calendar month, not position. */
function growth(c: PackContext, lag: number): number | null {
  const byMonth = revenueByMonth(c);
  const last = [...byMonth.keys()].sort().at(-1);
  if (!last) return null;
  const [y = 0, m = 1] = last.split("-").map(Number);
  const earlier = new Date(Date.UTC(y, m - 1 - lag, 1)).toISOString().slice(0, 7);
  const prior = byMonth.get(earlier);
  return prior === undefined ? null : percent((byMonth.get(last) ?? 0) - prior, prior);
}

export const salesOrders: Pack = {
  id: "sales-orders",
  label: "Sales orders",
  rowType: "transaction",
  roles: [
    role("order", "Order number", /order_?(no|num|number|id)$|^order$/i, { required: true }),
    ofRole("customer", "Customer", ROLES.customer, { required: true }),
    role("order_date", "Order date", /order_date|^date$|sale_date/i, { type: "date", required: true }),
    role("product", "Product", /^(product|item|sku)(_?(id|code|no|name))?$/i),
    role("quantity", "Quantity", /qty|quantity|units/i, { type: "number" }),
    role("unit_price", "Unit price", /unit_price|price/i, { type: "number" }),
    ofRole("amount", "Revenue", ROLES.amount, {
      names: /^(?!.*(price|discount)).*(revenue|amount|total|net|sales)/i,
    }),
    role("discount", "Discount", /discount/i, { type: "number" }),
  ],
  checks: [
    ruleCheck("Negative quantities", ["quantity"], (m) => ({
      kind: "compare_value",
      column: m.quantity,
      op: ">=",
      value: 0,
    })),
    outlierCheck("Price outliers", "unit_price", "product"),
    outlierCheck("Discount outliers", "discount"),
    ruleCheck("Orders outside trading days (weekends)", ["order_date"], (m) => ({
      kind: "weekday",
      column: m.order_date,
      allowed: WEEKDAYS,
    })),
  ],
  metrics: [
    {
      id: "revenue",
      label: "Revenue",
      formula: "Σ revenue",
      needs: ["amount"],
      compute: (c) => total(c, "amount"),
    },
    {
      id: "units",
      label: "Units",
      formula: "Σ quantity",
      needs: ["quantity"],
      compute: (c) => total(c, "quantity"),
    },
    {
      id: "orders",
      label: "Orders",
      formula: "count of distinct orders",
      needs: ["order"],
      compute: (c) => distinct(c, "order"),
    },
    {
      id: "aov",
      label: "Average order value",
      formula: "Σ revenue ÷ count of distinct orders",
      needs: ["amount", "order"],
      compute: (c) => ratio(total(c, "amount"), distinct(c, "order")),
    },
    {
      id: "mom_growth",
      label: "Month-on-month growth",
      formula: "(last month − previous month) ÷ previous month × 100",
      needs: ["amount", "order_date"],
      compute: (c) => growth(c, 1),
    },
    {
      id: "yoy_growth",
      label: "Year-on-year growth",
      formula: "(last month − same month last year) ÷ same month last year × 100",
      needs: ["amount", "order_date"],
      compute: (c) => growth(c, 12),
    },
    {
      id: "top10_customer_share",
      label: "Top-10 customer share",
      formula: "revenue of the 10 largest customers ÷ all revenue × 100",
      needs: ["customer", "amount"],
      compute: (c) => {
        const top = Object.values(totalsBy(c, "customer", "amount"))
          .sort((a, b) => b - a)
          .slice(0, 10);
        return percent(
          top.reduce((a, b) => a + b, 0),
          total(c, "amount"),
        );
      },
    },
  ],
  questions: [
    "What was revenue by month this year?",
    "Who are our top 10 customers?",
    "What is our average order value?",
    "How did last month compare with the month before?",
    "Are there orders with negative quantities?",
  ],
};
