import { describe, expect, it } from "vitest";
import { table } from "../cube/fixtures";
import type { Cell } from "../dataset/types";
import { chiSquare, wilson } from "../stats/inference";
import { dataset, fill } from "./fixtures";
import { rateBreakdowns } from "./outcome";
import { runTool } from "./registry";

/** 300 people: 60 leavers (20%). Shift B leaves three times as often as shift A; site shows no difference. */
const SHIFTS: [shift: string, left: string, n: number][] = [
  ["A", "yes", 15],
  ["A", "no", 135],
  ["B", "yes", 45],
  ["B", "no", 101],
  ["C", "no", 4],
];
const people: Cell[][] = SHIFTS.flatMap(([shift, left, n]) => fill(n, () => [shift, left])).map(
  ([shift, left], i) => [
    shift ?? null,
    i % 2 === 0 ? "x" : "y",
    left ?? null,
    20 + (i % 7),
    left === "yes" ? "2026-03-01" : null,
    left === "yes" ? i % 50 : 100 + i,
    `T${i % 12}`,
  ],
);
const HEADERS = ["shift", "site", "left", "age", "exit_date", "score", "team"];
const data = dataset(table("t", HEADERS, people));
const run = (tool: string, args: Record<string, unknown>) =>
  runTool(data, tool, { table: "t", outcome: "left", ...args });

describe("class_balance", () => {
  it("passes at exactly 20% and flags below it", () => {
    const even = run("class_balance", {});
    expect(even.hits).toEqual([]);
    expect(even.measures).toMatchObject({ rarer: "yes", share: 0.2, n: 300 });
    const rare = dataset(
      table("t", ["left"], [...fill(19, (): Cell[] => ["yes"]), ...fill(81, (): Cell[] => ["no"])]),
    );
    const out = runTool(rare, "class_balance", { table: "t", outcome: "left" });
    expect(out.hits).toHaveLength(1);
    expect(out.measures.share).toBe(0.19);
  });

  it("is not run unless the outcome has exactly two values", () => {
    expect(runTool(data, "class_balance", { table: "t", outcome: "shift" }).reason).toBe(
      "the outcome column needs exactly two values",
    );
  });
});

describe("group_rates", () => {
  const out = run("group_rates", { columns: ["shift", "site"], protected: ["shift"] });

  it("reports every group's rate with its Wilson interval and hides groups under 5", () => {
    expect(out.measures).toMatchObject({
      positive: "yes",
      "n_shift=A": 150,
      "rate_shift=A": 0.1,
      "n_shift=B": 146,
      "rate_shift=B": 45 / 146,
      hidden_shift: 1,
      hidden_site: 0,
      tested: 2,
    });
    expect(out.measures["low_shift=A"]).toBeCloseTo(wilson(15, 150).low, 12);
    expect(out.measures["high_shift=B"]).toBeCloseTo(wilson(45, 146).high, 12);
    expect(out.measures).not.toHaveProperty("rate_shift=C");
  });

  it("tests each column by chi-square and corrects the p-values together", () => {
    const expected = chiSquare([
      [15, 135],
      [45, 101],
    ]);
    expect(expected.applicable && out.measures.p_shift).toBeCloseTo(expected.applicable ? expected.p : 0, 12);
    expect(Number(out.measures.q_shift)).toBeCloseTo(Number(out.measures.p_shift) * 2, 12);
    expect(Number(out.measures.q_site)).toBeGreaterThan(0.05);
  });

  it("flags only the significant column and labels a protected one", () => {
    expect(out.hits.map((h) => h.column)).toEqual(["shift"]);
    expect(out.hits[0]?.detail).toMatch(/screening flag for review, not a finding of discrimination/);
    const plain = run("group_rates", { columns: ["shift"] });
    expect(plain.hits[0]?.detail).toBe("the outcome rate differs across shift");
  });

  it("can report the other outcome value, and lists every group in the breakdown", () => {
    expect(run("group_rates", { columns: ["shift"], positive: "no" }).measures["rate_shift=A"]).toBe(0.9);
    const [shift] = rateBreakdowns(data.tables[0] ?? table("t", [], []), {
      outcome: "left",
      positive: "yes",
      columns: ["shift"],
    });
    expect(shift?.groups.map((g) => g.value)).toEqual(["A", "B"]);
    expect(shift?.hidden).toBe(1);
  });

  it("does not test a column with fewer than two groups of 30 rows", () => {
    const small = run("group_rates", { columns: ["team"] });
    expect(small.measures.p_team).toBeNull();
    expect(small.measures["n_team=T0"]).toBe(25);
    expect(small.hits).toEqual([]);
  });
});

describe("target_leakage", () => {
  it("flags a column filled only for one outcome value", () => {
    const out = run("target_leakage", { column: "exit_date" });
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]?.detail).toBe("exit_date is filled only for one outcome value");
  });

  it("flags a numeric column that decides the outcome at a cut point", () => {
    expect(run("target_leakage", { column: "score" }).hits[0]?.detail).toMatch(
      /decides the outcome perfectly/,
    );
  });

  it("passes ordinary columns", () => {
    expect(run("target_leakage", { column: "age" }).hits).toEqual([]);
    expect(run("target_leakage", { column: "shift" }).hits).toEqual([]);
  });
});
