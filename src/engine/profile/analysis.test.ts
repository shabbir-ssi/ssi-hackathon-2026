import { describe, expect, it } from "vitest";
import { table } from "../cube/fixtures";
import type { Cell } from "../dataset/types";
import { fill } from "../tools/fixtures";
import { buildAnalysis } from "./analysis";

/**
 * T-43 (AC-43): every value of the analysis block equals its hand-computed answer. 20 people: team A has 10
 * (4 left), B has 6 (3 left), C has 4 (1 left), so 8 of 20 left and team C is under the 5-row floor.
 */
const TEAM = [...fill(10, () => "A"), ...fill(6, () => "B"), ...fill(4, () => "C")];
const LEFT = new Set([0, 1, 2, 3, 10, 11, 12, 16]);
const raw = table(
  "people",
  ["row_id", "team", "points", "double", "down", "left", "full_name", "health_condition", "note"],
  fill(20, (i): Cell[] => [
    i + 1,
    TEAM[i] ?? null,
    i + 1,
    2 * (i + 1),
    20 - i,
    LEFT.has(i) ? "Y" : "N",
    `Person ${i}`,
    i % 2 === 0 ? "a" : "b",
    i < 3 ? null : "x",
  ]),
);
const people = {
  ...raw,
  columns: raw.columns.map((c) => ({
    ...c,
    ...(c.id === "full_name" ? { masked: true } : {}),
    ...(c.id === "health_condition" ? { specialCategory: true } : {}),
  })),
};

describe("analysis block", () => {
  const analysis = buildAnalysis(people, { outcome: "left" });

  it("counts the file: rows, columns, types and empty cells", () => {
    expect(analysis.overview).toEqual({
      rows: 20,
      columns: 9,
      byType: { number: 4, string: 5 },
      emptyCells: 3,
    });
  });

  it("summarises each column, leaving masked and special-category columns out", () => {
    expect(analysis.columns.map((c) => c.id)).toEqual([
      "row_id",
      "team",
      "points",
      "double",
      "down",
      "left",
      "note",
    ]);
    const points = analysis.columns.find((c) => c.id === "points");
    expect(points).toMatchObject({ type: "number", distinct: 20, min: 1, max: 20, median: 10.5 });
    // 1…20 is symmetric about its mean.
    expect(points?.skewness).toBeCloseTo(0, 12);
    expect(analysis.columns.find((c) => c.id === "team")).toEqual({
      id: "team",
      type: "string",
      distinct: 3,
      top: [
        { value: "A", share: 0.5 },
        { value: "B", share: 0.3 },
        { value: "C", share: 0.2 },
      ],
    });
    // Shares are of the filled cells: 17 of 20 hold "x".
    expect(analysis.columns.find((c) => c.id === "note")?.top).toEqual([{ value: "x", share: 1 }]);
  });

  it("gives skewness its hand-computed value on a lopsided column", () => {
    // 1, 1, 1, 1, 6: mean 2, m2 = 4, m3 = 12; G1 = √(5·4)/3 · 12/8 = √5.
    const lopsided = table("t", ["v"], [[1], [1], [1], [1], [6]]);
    expect(buildAnalysis(lopsided).columns[0]?.skewness).toBeCloseTo(Math.sqrt(5), 12);
  });

  it("ranks relationships by |ρ| and leaves id columns out", () => {
    expect(analysis.relationships).toEqual([
      { a: "double", b: "down", rho: -1 },
      { a: "points", b: "double", rho: 1 },
      { a: "points", b: "down", rho: -1 },
    ]);
  });

  it("keeps only the 10 strongest relationships", () => {
    const wide = table(
      "w",
      ["a", "b", "c", "d", "e", "f"],
      fill(30, (i): Cell[] => [i, i * i, (i * 7) % 11, (i * 5) % 13, (i * 3) % 17, 30 - i]),
    );
    const { relationships } = buildAnalysis(wide);
    expect(relationships).toHaveLength(10);
    const strengths = relationships.map((r) => Math.abs(r.rho));
    expect(strengths).toEqual([...strengths].sort((x, y) => y - x));
  });

  it("gives the outcome rate for every group of every category column, hiding groups under 5", () => {
    const { outcome } = analysis;
    if (!outcome) throw new Error("no outcome block");
    // The rarer value "Y" is the positive one: 8 of 20.
    expect(outcome).toMatchObject({ column: "left", positiveShare: 0.4 });
    // Only team has groups of 5 or more; the masked, special-category, id and outcome columns never appear.
    expect(outcome.breakdowns.map((b) => b.by)).toEqual(["team"]);
    const [team] = outcome.breakdowns;
    if (!team) throw new Error("no team breakdown");
    // No group has 30 rows, so there is no test and no q-value.
    expect(team.q).toBeNull();
    expect(team.groups.map((g) => [g.value, g.n, g.rate])).toEqual([
      ["A", 10, 0.4],
      ["B", 6, 0.5],
    ]);
    // Wilson 95% intervals, by hand: 4/10 → 0.1682…0.6873; 3/6 → 0.1876…0.8124.
    const bounds = team.groups.flatMap((g) => [g.low, g.high]);
    const byHand = [0.16818032970623614, 0.6873262302663417, 0.1876163064826506, 0.8123836935173494];
    bounds.forEach((bound, i) => expect(bound).toBeCloseTo(byHand[i] ?? -1, 12));
    expect(bounds).toHaveLength(4);
  });

  it("reports the rate of the value the caller names as positive", () => {
    expect(buildAnalysis(people, { outcome: "left", positive: "N" }).outcome?.positiveShare).toBe(0.6);
  });

  it("has no outcome block without a confirmed two-value outcome", () => {
    expect(buildAnalysis(people).outcome).toBeUndefined();
    expect(buildAnalysis(people, { outcome: "team" }).outcome).toBeUndefined();
    expect(buildAnalysis(people, { outcome: "full_name" }).outcome).toBeUndefined();
  });
});
