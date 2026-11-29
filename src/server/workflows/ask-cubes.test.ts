import { describe, expect, it } from "vitest";
import type { CubeDefinition } from "@/engine/cube/definition";
import { askReplies, ORDERS_CUBE, ordersDataset } from "../../../evals/harness/ask-fixture";
import { dataBlock } from "../../../evals/harness/audit-replies";
import { recordedModels, type Responder } from "../../../evals/harness/recorded";
import { createCaller } from "../ai/provider";
import { CAPS, RunBudget } from "../budget/run-budget";
import { askPipeline } from "./ask";

/** Key 1 over a cube set (spec §5.3 step 5): the plan names one cube of the set and code runs it there. */
const dataset = await ordersDataset();
const [first] = dataset.tables;
if (!first) throw new Error("no table");
const table = first;

const byRegion: CubeDefinition = {
  ...ORDERS_CUBE,
  name: "by_region",
  subject: "Revenue and orders by region",
};
const byMonth: CubeDefinition = {
  ...ORDERS_CUBE,
  name: "by_month",
  subject: "Revenue over time",
  dimensions: [
    { name: "month", column: "order_date", timeGrain: "month", hierarchy: ["quarter", "month"] },
    { name: "quarter", column: "order_date", timeGrain: "quarter" },
  ],
  groupingSets: [[], ["month"], ["quarter"]],
};
const SET = [{ def: byRegion }, { def: byMonth }];

const PLAN_TASK = "Translate the question into a metric plan";
const base = { filters: [], order: null, limit: null, over: null, missing: [] };
/** Recorded key-1 replies, one per question, as Haiku gave them for this set. */
const PLANS: Record<string, object> = {
  "What was revenue by region?": { kind: "cube", cube: "by_region", target: "revenue", groupBy: ["region"] },
  "What was revenue by quarter?": { kind: "cube", cube: "by_month", target: "revenue", groupBy: ["quarter"] },
  "What is the average order value by region?": {
    kind: "cube",
    cube: "by_region",
    target: "avg_order",
    groupBy: ["region"],
  },
  "Is revenue rising?": { kind: "trend", cube: "by_month", target: "revenue", groupBy: [], over: "month" },
  "Revenue by quarter from the region cube?": {
    kind: "cube",
    cube: "by_region",
    target: "revenue",
    groupBy: ["quarter"],
  },
};

function replies(): Responder {
  const rest = askReplies({ sql: "SELECT SUM(amount) AS revenue FROM orders" });
  return (turn) => {
    if (!turn.system.includes(PLAN_TASK)) return rest(turn);
    const question = Object.keys(PLANS).find((q) => turn.prompt.endsWith(`${q}\n</data>`)) ?? "";
    return { ...base, ...PLANS[question] };
  };
}

async function askSet(question: string) {
  const models = recordedModels(replies());
  const call = createCaller({ models, budget: new RunBudget(CAPS.question) });
  const answer = await askPipeline(call, {
    question,
    dataset,
    table,
    cubes: SET,
    metrics: [],
    privacy: false,
  });
  const planTurn = models.turns.find((t) => t.system.includes(PLAN_TASK));
  return {
    answer,
    catalogue: dataBlock(planTurn?.prompt ?? "", "catalogue") as { cubes: { name: string }[] },
  };
}

describe("key 1 over every cube of the set", () => {
  it("shows key 1 every cube: name, subject, what a row is, dimensions with their levels, measures", async () => {
    const { catalogue } = await askSet("What was revenue by region?");
    expect(catalogue.cubes).toEqual([
      expect.objectContaining({
        name: "by_region",
        subject: "Revenue and orders by region",
        rowMeans: "one order_id",
      }),
      expect.objectContaining({
        name: "by_month",
        dimensions: [
          { name: "month", level: "month" },
          { name: "quarter", level: "quarter" },
        ],
        measures: [
          { name: "revenue", agg: "sum" },
          { name: "orders", agg: "count" },
        ],
        ratios: ["avg_order"],
      }),
    ]);
  });

  it("runs a region question on the region cube", async () => {
    const { answer } = await askSet("What was revenue by region?");
    expect(answer.interpretation).toMatchObject({ cube: "by_region", by: "region" });
    expect(answer.result?.rows).toEqual([
      { region: "East", revenue: 150 },
      { region: "North", revenue: 450 },
      { region: "South", revenue: 340 },
    ]);
  });

  it("runs a quarter question on the time cube, by its quarter level", async () => {
    const { answer } = await askSet("What was revenue by quarter?");
    expect(answer.interpretation).toMatchObject({ cube: "by_month", by: "quarter" });
    expect(answer.result?.rows).toEqual([
      { quarter: "2026-Q1", revenue: 510 },
      { quarter: "2026-Q2", revenue: 430 },
    ]);
  });

  it("rebuilds a ratio from its parts on the chosen cube", async () => {
    const { answer } = await askSet("What is the average order value by region?");
    expect(answer.formula).toBe("revenue / orders");
    expect(answer.result?.rows).toContainEqual({ region: "North", avg_order: 150 });
  });

  it("runs a trend on the time cube", async () => {
    const { answer } = await askSet("Is revenue rising?");
    expect(answer.interpretation).toMatchObject({ cube: "by_month", over: "month" });
    expect(answer.result?.rows).toHaveLength(6);
  });

  it("refuses to run a plan on a cube that lacks its dimension; the SQL key answers alone", async () => {
    const { answer } = await askSet("Revenue by quarter from the region cube?");
    expect(answer).toMatchObject({ verifiedBy: "one_path", path: "sql" });
    expect(answer.keys?.detail).toBe("the cube by_region has no quarter");
  });
});
