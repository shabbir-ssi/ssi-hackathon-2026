import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { headcount, headcountCube } from "../cube/fixtures";
import type { CubeDefinition } from "../cube/definition";
import { fromOssieYaml, OSSIE_VERSION, toOssieYaml } from "./ossie";

/** T-30 (AC-30, YAML part): the Ossie export parses and round-trips to the same CubeDefinition. */

const pipeline: CubeDefinition = {
  table: "deals",
  grain: "deal_id",
  factType: "accumulating_snapshot",
  dimensions: [{ name: "region", column: "Sales Region", topN: 10 }],
  measures: [
    { name: "won", column: "won", agg: "sum", additivity: "additive" },
    { name: "lost", column: "lost", agg: "sum", additivity: "additive" },
    { name: "median_amount", column: "amount", agg: "median", additivity: "non_additive" },
  ],
  metrics: [{ name: "win_rate", formula: "won / (won + lost)", parts: ["won", "lost"] }],
  groupingSets: [[], ["region"]],
  privacy: { minGroupSize: 5 },
};

describe("Ossie export", () => {
  it.each([
    ["headcount snapshot", headcountCube],
    ["sales pipeline", pipeline],
  ])("round-trips the %s cube exactly", (_, def) => {
    expect(fromOssieYaml(toOssieYaml(def))).toEqual(def);
  });

  it("writes a portable Ossie model", () => {
    const model = parse(toOssieYaml(headcountCube, headcount));
    const [dataset] = model.datasets;
    expect(model.version).toBe(OSSIE_VERSION);
    expect(dataset.source).toBe("headcount");
    expect(dataset.primary_key).toEqual(["month", "dept"]);
    expect(dataset.fields[0]).toMatchObject({
      name: "month",
      dimension: { is_time: true },
      datatype: "Date",
    });
    expect(dataset.metrics[0].expression.dialects[0]).toEqual({
      dialect: "ANSI_SQL",
      expression: "SUM(headcount)",
    });
  });

  it("expands ratio metrics into SQL over their parts and quotes awkward column names", () => {
    const [dataset] = parse(toOssieYaml(pipeline)).datasets;
    const sqlOf = (name: string) =>
      dataset.metrics.find((m: { name: string }) => m.name === name).expression.dialects[0].expression;
    expect(sqlOf("win_rate")).toBe("(SUM(won) / (SUM(won) + SUM(lost)))");
    expect(sqlOf("median_amount")).toBe("PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY amount)");
    expect(dataset.fields[0].expression.dialects[0].expression).toBe('"Sales Region"');
    expect(dataset.primary_key).toEqual(["key_deal_id"]);
  });

  it("refuses YAML that is not a cube", () => {
    expect(() => fromOssieYaml("name: x\ndatasets: []\n")).toThrow();
  });
});
