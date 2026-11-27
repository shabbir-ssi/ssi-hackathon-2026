import { describe, expect, it } from "vitest";
import { buildCube, dimensionLabels, OTHER, slice } from "./build";
import { cubeDefinitionSchema, type CubeDefinition } from "./definition";
import { designCube, MAX_DESIGNS } from "./design-loop";
import { headcount, headcountCube, table } from "./fixtures";
import { evaluateFormula, formulaParts, parseFormula, renderFormula } from "./formula";
import { tieOut } from "./tie-out";
import { validateCube } from "./validate";

/** T-29 (AC-29): grain, additivity, tie-out, ratios from parts, top-N and the two-attempt limit. */

const deals = table(
  "deals",
  ["deal_id", "region", "rep", "won", "lost", "amount"],
  [
    ["D1", "North", "Ann", 1, 0, 100],
    ["D2", "North", "Ann", 0, 1, 50],
    ["D3", "North", "Bo", 1, 0, 70],
    ["D4", "South", "Cy", 1, 0, 30],
    ["D5", "South", "Cy", 0, 1, 20],
    ["D6", "South", "Di", 0, 1, 10],
    ["D7", "South", "Di", 0, 1, 40],
  ],
);

const dealsCube: CubeDefinition = {
  table: "deals",
  grain: "deal_id",
  factType: "accumulating_snapshot",
  dimensions: [
    { name: "region", column: "region" },
    { name: "rep", column: "rep" },
  ],
  measures: [
    { name: "won", column: "won", agg: "sum", additivity: "additive" },
    { name: "lost", column: "lost", agg: "sum", additivity: "additive" },
    { name: "amount", column: "amount", agg: "sum", additivity: "additive" },
  ],
  metrics: [{ name: "win_rate", formula: "won / (won + lost)", parts: ["won", "lost"] }],
  groupingSets: [[], ["region"], ["region", "rep"]],
};

describe("formulas", () => {
  it("parses, evaluates and renders without eval", () => {
    const tree = parseFormula("won / (won + lost) * 100");
    expect(formulaParts(tree)).toEqual(["won", "lost"]);
    expect(evaluateFormula(tree, { won: 1, lost: 3 })).toBe(25);
    expect(evaluateFormula(tree, { won: 0, lost: 0 })).toBeNull();
    expect(renderFormula(tree, (p) => `SUM(${p})`)).toBe("((SUM(won) / (SUM(won) + SUM(lost))) * 100)");
  });

  it("rejects anything but arithmetic", () => {
    expect(() => parseFormula("process.exit()")).toThrow();
    expect(() => parseFormula("won / (lost")).toThrow(/parenthesis/);
    expect(() => parseFormula("won; lost")).toThrow(/unexpected/);
  });
});

describe("definition shape", () => {
  it("accepts a valid definition", () => {
    expect(cubeDefinitionSchema.safeParse(dealsCube).success).toBe(true);
  });

  it("rejects unknown references and missing rollups", () => {
    const bad = {
      ...dealsCube,
      groupingSets: [["segment"]],
      metrics: [{ name: "x", formula: "won / total", parts: ["won"] }],
      measures: [
        ...dealsCube.measures,
        { name: "bal", column: "amount", agg: "sum", additivity: "semi_additive" },
      ],
    };
    const result = cubeDefinitionSchema.safeParse(bad);
    const messages = result.success ? [] : result.error.issues.map((i) => i.message);
    expect(messages).toEqual(
      expect.arrayContaining([
        "grouping set uses unknown dimension segment",
        "metric x uses total, which is not in its parts",
        "semi-additive measure bal needs semiAdditiveRollup (period_end or average)",
      ]),
    );
  });
});

describe("validation against the data", () => {
  it("passes a sound design", () => {
    expect(validateCube(dealsCube, deals)).toEqual([]);
    expect(validateCube(headcountCube, headcount)).toEqual([]);
  });

  it("rejects a grain that is not unique", () => {
    expect(validateCube({ ...dealsCube, grain: "region" }, deals)[0]).toMatch(/not unique: row 2/);
  });

  it("rejects a semi-additive measure declared additive", () => {
    const additive = {
      ...headcountCube,
      measures: [
        { name: "headcount", column: "headcount", agg: "sum" as const, additivity: "additive" as const },
      ],
    };
    expect(validateCube(additive, headcount)).toEqual([expect.stringMatching(/declare it semi_additive/)]);
  });

  it("rejects averages declared additive and rates summed", () => {
    const def = {
      ...dealsCube,
      measures: [
        { name: "avg_amount", column: "amount", agg: "avg" as const, additivity: "additive" as const },
        { name: "win_rate_pct", column: "won", agg: "sum" as const, additivity: "additive" as const },
      ],
      metrics: [],
    };
    expect(validateCube(def, deals)).toEqual([
      expect.stringMatching(/never additive/),
      expect.stringMatching(/rate or unit value/),
    ]);
  });
});

describe("building", () => {
  const cells = buildCube(dealsCube, deals);

  it("ties out across every grouping set", () => {
    expect(tieOut(dealsCube, deals, cells)).toEqual([]);
  });

  it("detects a cell that does not tie out", () => {
    const broken = cells.map((c) =>
      c.key.rep === "Ann" ? { ...c, measures: { ...c.measures, amount: 1 } } : c,
    );
    expect(tieOut(dealsCube, deals, broken)).toEqual([
      "amount by (region, rep) adds to 171; the data totals 320",
    ]);
  });

  it("recomputes ratios from their parts at every level, never averaging", () => {
    const rate = (set: string[]) => slice(cells, set).map((c) => c.metrics.win_rate);
    expect(rate([])).toEqual([3 / 7]);
    expect(rate(["region"])).toEqual([2 / 3, 1 / 4]);
    // The average of the regional rates would be 0.4583; the true overall rate is 0.4286.
    expect(rate([])[0]).not.toBeCloseTo((2 / 3 + 1 / 4) / 2, 3);
  });

  it("folds a dimension over 50 values into top 49 + Other", () => {
    const values = Array.from({ length: 60 }, (_, i) => `v${String(i).padStart(2, "0")}`);
    const labels = dimensionLabels({ name: "d", column: "d" }, [...values, "v00", "v01"]);
    expect(new Set(labels).size).toBe(50);
    expect(labels.filter((l) => l === OTHER)).toHaveLength(11);
    expect(labels).toContain("v00");
  });
});

describe("design loop", () => {
  it("feeds problems back and accepts the corrected design", async () => {
    const feedback: (readonly string[])[] = [];
    const proposals = [{ ...dealsCube, grain: "region" }, dealsCube];
    const outcome = await designCube(async (f) => {
      feedback.push(f);
      return proposals.shift();
    }, deals);
    expect(outcome.ok).toBe(true);
    expect(feedback[1]?.[0]).toMatch(/not unique/);
    expect(outcome.attempts.map((a) => a.problems.length)).toEqual([1, 0]);
  });

  it(`fails with a reason after ${MAX_DESIGNS} rejected designs`, async () => {
    let calls = 0;
    const outcome = await designCube(async () => {
      calls += 1;
      return { ...dealsCube, grain: "region" };
    }, deals);
    expect(calls).toBe(MAX_DESIGNS);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.reason).toMatch(/rejected 2 times: grain \(region\) is not unique/);
  });

  it("rejects output that is not a cube definition at all", async () => {
    const outcome = await designCube(async () => ({ hello: "world" }), deals);
    expect(outcome.ok).toBe(false);
  });
});
