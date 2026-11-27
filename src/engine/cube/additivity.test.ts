import { describe, expect, it } from "vitest";
import { RefusedError } from "@/lib/errors";
import { aggregate, rollupAcrossTime } from "./additivity";
import { buildCube, slice } from "./build";
import { headcount, headcountCube } from "./fixtures";

/** T-8 (AC-8): headcount rolled up to a year uses period-end (or average); summing months is refused. */
const [measure] = headcountCube.measures;
if (!measure) throw new Error("fixture has no measure");
const months = [
  { period: "2026-01-31", value: 15 },
  { period: "2026-03-31", value: 18 },
  { period: "2026-02-28", value: 18 },
];

describe("semi-additive rollup across time", () => {
  it("uses the period-end value, whatever order the periods arrive in", () => {
    expect(rollupAcrossTime(measure, months)).toBe(18);
  });

  it("uses the average when declared", () => {
    expect(rollupAcrossTime({ ...measure, semiAdditiveRollup: "average" }, months)).toBe(17);
  });

  it("refuses to sum headcount across months", () => {
    expect(() => rollupAcrossTime(measure, months, "sum")).toThrow(RefusedError);
  });

  it("refuses to roll up a non-additive measure", () => {
    expect(() => rollupAcrossTime({ ...measure, additivity: "non_additive" }, months)).toThrow(/parts/);
  });

  it("sums additive measures across time", () => {
    expect(rollupAcrossTime({ ...measure, additivity: "additive" }, months)).toBe(51);
  });
});

describe("headcount cube", () => {
  const cells = buildCube(headcountCube, headcount);

  it("reports the quarter's headcount as period-end, not 51", () => {
    expect(slice(cells, [])[0]?.measures.headcount).toBe(18);
  });

  it("gives each department its own period-end value", () => {
    expect(slice(cells, ["dept"]).map((c) => [c.key.dept, c.measures.headcount])).toEqual([
      ["Ops", 7],
      ["Sales", 11],
    ]);
  });

  it("adds across departments within a month", () => {
    expect(slice(cells, ["month"]).map((c) => c.measures.headcount)).toEqual([15, 18, 18]);
  });
});

describe("aggregate", () => {
  it("handles every aggregation over mixed cells", () => {
    const cells = [3, null, 1, "x", 2];
    expect(aggregate({ agg: "sum" }, cells)).toBe(6);
    expect(aggregate({ agg: "count" }, cells)).toBe(4);
    expect(aggregate({ agg: "avg" }, cells)).toBe(2);
    expect(aggregate({ agg: "median" }, cells)).toBe(2);
    expect(aggregate({ agg: "min" }, cells)).toBe(1);
    expect(aggregate({ agg: "max" }, [])).toBeNull();
  });
});
