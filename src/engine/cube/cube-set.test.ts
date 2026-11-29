import { describe, expect, it } from "vitest";
import { slice } from "./build";
import type { CubeDefinition } from "./definition";
import { checkProposal, designCubeSet, SET_LIMITS, type Redo } from "./design-loop";
import { table } from "./fixtures";
import { cubeSource } from "./rollup";
import { timeLabel, withTimeHierarchy } from "./time";

/** The cube set (spec §5.2, AC-17, AC-29): several cubes per file, each checked and built; failures dropped. */
const lines = table(
  "lines",
  ["order_id", "line_no", "order_date", "customer", "region", "product", "category", "qty", "revenue"],
  [
    ["O1", 1, "2026-01-05", "Acme", "North", "Bolt", "Hardware", 2, 20],
    ["O1", 2, "2026-01-05", "Acme", "North", "Nut", "Hardware", 10, 5],
    ["O2", 1, "2026-02-11", "Birch", "South", "Saw", "Tools", 1, 40],
    ["O3", 1, "2026-02-20", "Acme", "North", "Saw", "Tools", 1, 40],
    ["O3", 2, "2026-02-20", "Acme", "North", "Bolt", "Hardware", 4, 40],
    ["O4", 1, "2026-04-02", "Cedar", "East", "Drill", "Tools", 1, 90],
    ["O5", 1, "2026-05-30", "Birch", "South", "Nut", "Hardware", 20, 10],
  ],
);

const byProduct = {
  name: "lines_by_product",
  subject: "Order lines by product and category",
  table: "lines",
  grain: "order_id, line_no",
  factType: "transaction",
  dimensions: [
    { name: "product", column: "product" },
    { name: "category", column: "category" },
  ],
  measures: [
    { name: "revenue", column: "revenue", agg: "sum", additivity: "additive" },
    { name: "units", column: "qty", agg: "sum", additivity: "additive" },
    { name: "lines", column: "line_no", agg: "count", additivity: "additive" },
  ],
  metrics: [{ name: "revenue_per_line", formula: "revenue / lines", parts: ["revenue", "lines"] }],
  groupingSets: [[], ["product"], ["category"], ["category", "product"]],
} satisfies CubeDefinition;

const byCustomer = {
  ...byProduct,
  name: "by_customer",
  subject: "Revenue and orders by customer",
  dimensions: [
    { name: "customer", column: "customer", topN: 2 },
    { name: "region", column: "region" },
  ],
  measures: [
    { name: "revenue", column: "revenue", agg: "sum", additivity: "additive" },
    { name: "orders", column: "order_id", agg: "count_distinct", additivity: "non_additive" },
  ],
  metrics: [{ name: "revenue_per_order", formula: "revenue / orders", parts: ["revenue", "orders"] }],
  groupingSets: [[], ["customer"], ["region"]],
} satisfies CubeDefinition;

const byMonth = {
  ...byProduct,
  name: "by_month",
  subject: "Revenue over time",
  dimensions: [{ name: "month", column: "order_date", timeGrain: "month" }],
  measures: [{ name: "revenue", column: "revenue", agg: "sum", additivity: "additive" }],
  metrics: [],
  groupingSets: [[], ["month"]],
} satisfies CubeDefinition;

const orders = {
  name: "orders",
  subject: "Orders rolled up from their lines",
  table: "lines",
  rollup: { by: "order_id" },
  grain: "order_id",
  factType: "transaction",
  dimensions: [
    { name: "customer", column: "customer" },
    { name: "region", column: "region" },
  ],
  measures: [
    { name: "revenue", column: "revenue", agg: "sum", additivity: "additive" },
    { name: "orders", column: "order_id", agg: "count", additivity: "additive" },
    { name: "lines", column: "line_count", agg: "sum", additivity: "additive" },
  ],
  metrics: [{ name: "avg_order_value", formula: "revenue / orders", parts: ["revenue", "orders"] }],
  groupingSets: [[], ["region"], ["customer"]],
} satisfies CubeDefinition;

const total = (cells: ReturnType<typeof slice>, key: string) =>
  cells[0]?.measures[key] ?? cells[0]?.metrics[key];

describe("a cube set from one design", () => {
  it("builds every valid cube of the set, each tied out, in one call", async () => {
    let calls = 0;
    const outcome = await designCubeSet(async () => {
      calls += 1;
      return [byProduct, byCustomer, byMonth, orders];
    }, lines);
    expect(calls).toBe(1);
    expect(outcome.designs).toBe(1);
    expect(outcome.dropped).toEqual([]);
    expect(outcome.built.map((b) => b.definition.name)).toEqual([
      "lines_by_product",
      "by_customer",
      "by_month",
      "orders",
    ]);
    for (const b of outcome.built) expect(total(slice(b.cells, []), "revenue")).toBe(245);
  });

  it("counts distinct values and rebuilds averages from parts at every level", () => {
    const checked = checkProposal(byCustomer, lines);
    if (!("cells" in checked)) throw new Error(checked.problems.join("; "));
    const acme = slice(checked.cells, ["customer"]).find((c) => c.key.customer === "Acme");
    expect(acme?.measures).toMatchObject({ revenue: 105, orders: 2 });
    expect(acme?.metrics.revenue_per_order).toBe(52.5);
    // topN 2: the third customer folds into "Other".
    expect(slice(checked.cells, ["customer"]).map((c) => c.key.customer)).toEqual(["Acme", "Birch", "Other"]);
    expect(total(slice(checked.cells, []), "orders")).toBe(5);
  });

  it("rejects a distinct count declared additive", () => {
    const [revenue, distinct] = byCustomer.measures;
    const bad = { ...byCustomer, measures: [revenue, { ...distinct, additivity: "additive" }] };
    const checked = checkProposal(bad, lines);
    expect("problems" in checked && checked.problems[0]).toMatch(/count_distinct, which is never additive/);
  });

  it("refuses a semi-additive row count on a list with one row per entity, and keeps it on a snapshot", () => {
    const staff = table(
      "staff",
      ["emp", "hired", "dept"],
      [
        ["E1", "2026-01-10", "Ops"],
        ["E2", "2026-02-11", "Ops"],
        ["E3", "2026-02-12", "Sales"],
      ],
    );
    const counted = {
      table: "staff",
      grain: "emp",
      factType: "periodic_snapshot",
      dimensions: [{ name: "month", column: "hired", timeGrain: "month" }],
      measures: [
        {
          name: "headcount",
          column: "emp",
          agg: "count",
          additivity: "semi_additive",
          semiAdditiveRollup: "period_end",
        },
      ],
      metrics: [],
      groupingSets: [[], ["month"]],
    };
    const list = checkProposal(counted, staff);
    expect("problems" in list && list.problems[0]).toMatch(
      /one row per entity, which add up: declare it additive/,
    );
    const snapshot = table(
      "staff",
      ["emp", "month", "dept"],
      ["E1", "E2"].flatMap((e) => ["2026-01-31", "2026-02-28"].map((m) => [e, m, "Ops"])),
    );
    const monthly = {
      ...counted,
      grain: "emp, month",
      dimensions: [{ name: "month", column: "month", timeGrain: "month" }],
    };
    const kept = checkProposal(monthly, snapshot);
    if (!("cells" in kept)) throw new Error(kept.problems.join("; "));
    expect(total(slice(kept.cells, []), "headcount")).toBe(2);
  });
});

describe("time hierarchies", () => {
  it("labels a date at each level", () => {
    expect(
      ["day", "week", "month", "quarter", "year"].map((g) => timeLabel("2026-03-14", g as "day")),
    ).toEqual(["2026-03-14", "2026-W11", "2026-03", "2026-Q1", "2026"]);
    expect(timeLabel("2027-01-01", "week")).toBe("2026-W53");
    expect(timeLabel("n/a", "month")).toBeNull();
  });

  it("adds the coarser levels and a grouping for each above a month dimension", () => {
    const def = withTimeHierarchy(byMonth, lines);
    expect(def.dimensions.map((d) => [d.name, d.timeGrain])).toEqual([
      ["month", "month"],
      ["month_quarter", "quarter"],
      ["month_year", "year"],
    ]);
    expect(def.dimensions[0]?.hierarchy).toEqual(["month_year", "month_quarter", "month"]);
    expect(def.groupingSets).toEqual([[], ["month"], ["month_quarter"], ["month_year"]]);
  });

  it("builds every level and ties each out to the total", () => {
    const checked = checkProposal(byMonth, lines);
    if (!("cells" in checked)) throw new Error(checked.problems.join("; "));
    expect(slice(checked.cells, ["month"]).map((c) => [c.key.month, c.measures.revenue])).toEqual([
      ["2026-01", 25],
      ["2026-02", 120],
      ["2026-04", 90],
      ["2026-05", 10],
    ]);
    expect(
      slice(checked.cells, ["month_quarter"]).map((c) => [c.key.month_quarter, c.measures.revenue]),
    ).toEqual([
      ["2026-Q1", 145],
      ["2026-Q2", 100],
    ]);
  });

  it("adds a code-made time cube when no design groups by date", async () => {
    const outcome = await designCubeSet(async () => [byProduct], lines);
    const time = outcome.built.find((b) => b.design === "code");
    expect(time?.definition.name).toBe("by_time");
    expect(time?.definition.dimensions.map((d) => d.timeGrain)).toEqual(["month", "quarter", "year"]);
    expect(total(slice(time?.cells ?? [], []), "revenue")).toBe(245);
  });
});

describe("roll-ups", () => {
  it("makes one row per order, summing lines and counting them", () => {
    const source = cubeSource(orders, lines);
    if (!("table" in source)) throw new Error(source.problems.join("; "));
    expect(source.table.rows).toBe(5);
    expect(source.table.columns.map((c) => c.id)).toEqual([
      "order_id",
      "customer",
      "region",
      "revenue",
      "line_count",
    ]);
    const checked = checkProposal(orders, lines);
    if (!("cells" in checked)) throw new Error(checked.problems.join("; "));
    expect(total(slice(checked.cells, []), "avg_order_value")).toBe(49);
    expect(total(slice(checked.cells, []), "lines")).toBe(7);
  });

  it("rejects a dimension that varies within one order", () => {
    const bad = {
      ...orders,
      dimensions: [{ name: "product", column: "product" }],
      groupingSets: [[], ["product"]],
    };
    const checked = checkProposal(bad, lines);
    expect("problems" in checked && checked.problems[0]).toMatch(/product varies within one order_id/);
  });
});

describe("redo and drop", () => {
  const badGrain = { ...byCustomer, grain: "customer" };

  it("sends only the rejected cubes back, once, with code's reasons; the others stand", async () => {
    const asked: (readonly Redo[])[] = [];
    const outcome = await designCubeSet(async (redo) => {
      asked.push(redo);
      return redo.length === 0 ? [byProduct, badGrain, byMonth] : [byCustomer];
    }, lines);
    expect(asked).toHaveLength(2);
    expect(asked[1]?.map((r) => r.name)).toEqual(["by_customer"]);
    expect(asked[1]?.[0]?.problems[0]).toMatch(/not unique/);
    expect(outcome.built.map((b) => [b.definition.name, b.design])).toEqual([
      ["lines_by_product", 1],
      ["by_month", 1],
      ["by_customer", 2],
    ]);
    expect(outcome.rejections).toEqual([
      { name: "by_customer", attempt: 1, problems: [expect.stringMatching(/not unique/)] },
    ]);
    expect(outcome.designs).toBe(2);
  });

  it("drops a cube still failing after the redo, with its reason, and keeps the rest", async () => {
    const outcome = await designCubeSet(async () => [byProduct, badGrain, byMonth], lines);
    expect(outcome.built.map((b) => b.definition.name)).toEqual(["lines_by_product", "by_month"]);
    expect(outcome.dropped).toEqual([
      {
        name: "by_customer",
        subject: "Revenue and orders by customer",
        reason: expect.stringMatching(/not unique/),
      },
    ]);
  });

  it("rejects a second cube with a name already used", async () => {
    const outcome = await designCubeSet(async () => [byProduct, byProduct], lines);
    expect(outcome.dropped[0]?.reason).toMatch(/already named lines_by_product/);
    expect(outcome.built.filter((b) => b.definition.name === "lines_by_product")).toHaveLength(1);
  });

  it("redoes the whole set when no design arrived, and ends with no cube (never a throw) when none comes", async () => {
    const asked: (readonly Redo[])[] = [];
    const none = await designCubeSet(async (redo) => {
      asked.push(redo);
      return null;
    }, lines);
    expect(asked[1]?.[0]?.problems).toEqual(["no usable cube set arrived"]);
    expect(none.built).toEqual([]);
    expect(none.dropped).toEqual([{ name: "cube_set", subject: null, reason: "no usable cube set arrived" }]);
    const second = await designCubeSet(async (redo) => (redo.length ? [byProduct, byMonth] : null), lines);
    expect(second.built.map((b) => b.definition.name)).toEqual(["lines_by_product", "by_month"]);
    expect(second.dropped).toEqual([]);
  });

  it("rejects a cube with too many cells", () => {
    const day = (i: number) => new Date(Date.UTC(1970, 0, 1 + i)).toISOString().slice(0, 10);
    const rows = Array.from({ length: SET_LIMITS.maxCellsPerCube + 1 }, (_, i) => [`r${i}`, day(i), 1]);
    const daily = table("daily", ["id", "date", "amount"], rows);
    const checked = checkProposal(
      {
        table: "daily",
        grain: "id",
        factType: "transaction",
        dimensions: [{ name: "day", column: "date", timeGrain: "day" }],
        measures: [{ name: "amount", column: "amount", agg: "sum", additivity: "additive" }],
        metrics: [],
        groupingSets: [[], ["day"]],
      },
      daily,
    );
    expect("problems" in checked && checked.problems[0]).toMatch(/cells, over 20000/);
  });
});
