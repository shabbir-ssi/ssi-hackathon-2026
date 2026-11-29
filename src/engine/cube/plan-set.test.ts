import { describe, expect, it } from "vitest";
import { buildCube } from "./build";
import type { CubeDefinition } from "./definition";
import { headcount, headcountCube, table } from "./fixtures";
import { pickCube } from "./pick";
import { executePlan, type MetricPlan, type PlanCube } from "./plan";

/** Running key 1's plan on the cube it names: picking, a derived cube's stored cells, a roll-up, privacy. */
const staff = table(
  "staff",
  ["emp", "dept", "grade", "pay", "left"],
  [
    ["E1", "Ops", "G1", 30, 0],
    ["E2", "Ops", "G1", 32, 1],
    ["E3", "Ops", "G2", 40, 0],
    ["E4", "Ops", "G2", 41, 0],
    ["E5", "Ops", "G2", 39, 1],
    ...[35, 36, 37, 38, 39, 40].map((pay, i) => [`S${i}`, "Sales", "G1", pay, 0]),
    ["H1", "HR", "G3", 50, 0],
    ["H2", "HR", "G3", 52, 0],
  ],
);

const payByGrade: CubeDefinition = {
  name: "pay_by_grade",
  table: "staff",
  grain: "emp",
  factType: "entity",
  dimensions: [
    { name: "dept", column: "dept" },
    { name: "grade", column: "grade" },
  ],
  measures: [
    { name: "pay", column: "pay", agg: "sum", additivity: "additive" },
    { name: "staff", column: "emp", agg: "count", additivity: "additive" },
    { name: "leavers", column: "left", agg: "sum", additivity: "additive" },
  ],
  metrics: [{ name: "avg_pay", formula: "pay / staff", parts: ["pay", "staff"] }],
  groupingSets: [[], ["dept"], ["grade"]],
  privacy: { minGroupSize: 5 },
};

const derived: PlanCube = {
  def: { ...headcountCube, name: "headcount_by_month" },
  cells: buildCube(headcountCube, headcount),
};
const set: PlanCube[] = [{ def: payByGrade }, derived];

const plan = (p: Partial<MetricPlan>): MetricPlan => ({
  kind: "cube",
  cube: null,
  target: null,
  groupBy: [],
  filters: [],
  order: null,
  limit: null,
  over: null,
  missing: [],
  ...p,
});

describe("picking the cube", () => {
  it("takes the named cube, or the first that has everything when none is named", () => {
    expect(pickCube(plan({ cube: "pay_by_grade", target: "pay" }), set)).toMatchObject({
      cube: { def: payByGrade },
    });
    expect(pickCube(plan({ target: "headcount", groupBy: ["dept"] }), set)).toMatchObject({ cube: derived });
    expect(pickCube(plan({ cube: "nope", target: "pay" }), set)).toEqual({
      reason: "this file has no cube named nope",
      missing: [],
    });
    expect(pickCube(plan({ cube: "pay_by_grade", target: "headcount" }), set)).toMatchObject({
      reason: "the cube pay_by_grade has no headcount",
    });
    expect(pickCube(plan({ cube: "pay_by_grade", target: null }), set)).toMatchObject({
      reason: "the metric plan names no measure",
    });
  });
});

describe("running the plan on the picked cube", () => {
  it("rebuilds a cube over the file's table and hides groups under its privacy floor", () => {
    const outcome = executePlan(plan({ cube: "pay_by_grade", target: "avg_pay", groupBy: ["dept"] }), {
      table: staff,
      cubes: set,
      packMetrics: [],
    });
    if (!outcome.ok) throw new Error(outcome.reason);
    // HR (2 people) is hidden; Ops, the smaller visible sibling, is hidden too so HR can't be worked out.
    expect(outcome.result.rows).toEqual([
      { dept: "HR", avg_pay: null },
      { dept: "Ops", avg_pay: null },
      { dept: "Sales", avg_pay: 37.5 },
    ]);
    expect(outcome.result.suppressed).toBe(2);
    expect(outcome.interpretation).toMatchObject({ cube: "pay_by_grade" });
  });

  it("reads a derived cube from its stored cells, grouping by a filtered dimension", () => {
    const outcome = executePlan(
      plan({
        cube: "headcount_by_month",
        target: "headcount",
        filters: [{ dimension: "dept", values: ["sales"] }],
      }),
      { table: staff, cubes: set, packMetrics: [] },
    );
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.result).toMatchObject({
      columns: ["dept", "headcount"],
      rows: [{ dept: "Sales", headcount: 11 }],
    });
  });

  it("says which groupings a derived cube holds when asked for another", () => {
    const narrow: PlanCube = { ...derived, cells: derived.cells?.filter((c) => c.set.length < 2) ?? [] };
    const outcome = executePlan(plan({ target: "headcount", groupBy: ["month", "dept"] }), {
      table: staff,
      cubes: [narrow],
      packMetrics: [],
    });
    expect(outcome).toMatchObject({ ok: false, reason: expect.stringMatching(/holds only these groupings/) });
  });

  it("runs a trend over a derived cube's time grouping", () => {
    const outcome = executePlan(plan({ kind: "trend", target: "headcount", over: "month" }), {
      table: staff,
      cubes: [derived],
      packMetrics: [],
    });
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.result.rows.map((r) => r.headcount)).toEqual([15, 18, 18]);
  });

  it("rebuilds a roll-up cube from the file's rows at question time", () => {
    const lines = table(
      "lines",
      ["order_id", "line", "region", "amount"],
      [
        ["O1", 1, "N", 10],
        ["O1", 2, "N", 30],
        ["O2", 1, "S", 5],
      ],
    );
    const orders: CubeDefinition = {
      name: "orders",
      table: "lines",
      rollup: { by: "order_id" },
      grain: "order_id",
      factType: "transaction",
      dimensions: [{ name: "region", column: "region" }],
      measures: [{ name: "biggest_order", column: "amount", agg: "max", additivity: "non_additive" }],
      metrics: [],
      groupingSets: [[], ["region"]],
    };
    const outcome = executePlan(plan({ target: "biggest_order" }), {
      table: lines,
      cubes: [{ def: orders }],
      packMetrics: [],
    });
    if (!outcome.ok) throw new Error(outcome.reason);
    expect(outcome.result.rows).toEqual([{ biggest_order: 40 }]);
    expect(outcome.rowsUsed).toBe(2);
  });
});
