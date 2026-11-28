import { describe, expect, it } from "vitest";
import { columns, fill, normal, random } from "./fixtures";
import { runTool } from "./registry";

const N = 600;
const next = random(21);
const z = normal(random(22));
const rise = fill(N, () => 11 + Math.floor(next() * 15));
const pay = fill(N, () => Math.round(3000 + 900 * z()));
const data = columns({
  level: fill(N, (i) => 1 + (i % 4)),
  level_name: fill(N, (i) => ["Junior", "Mid", "Senior", "Lead"][i % 4] ?? null),
  site: fill(N, () => ["North", "South", "East"][Math.floor(next() * 3)] ?? null),
  rise,
  rating: rise.map((v) => (v >= 20 ? 4 : 3)),
  band: rise.map((v) => (v >= 21 ? "high" : v >= 15 ? "mid" : "low")),
  pay,
  pay_annual: pay.map((v) => v * 12 + Math.round(40 * z())),
  noise: fill(N, () => Math.round(next() * 100_000) / 100),
  bunched: fill(N, () => Math.round(1000 * next() ** 4)),
  row: fill(N, (i) => i + 1),
});
const run = (tool: string, args: Record<string, unknown>) => runTool(data, tool, { table: "t", ...args });

describe("functional_dependency", () => {
  it("flags two columns that map one-to-one", () => {
    const out = run("functional_dependency", { a: "level", b: "level_name" });
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]?.where).toBe("t.level ~ level_name");
  });

  it("passes unrelated categories and one-way dependencies", () => {
    expect(run("functional_dependency", { a: "level", b: "site" }).hits).toEqual([]);
    expect(run("functional_dependency", { a: "band", b: "rating" }).hits).toEqual([]);
  });

  it("is not run outside 2–50 distinct values", () => {
    expect(run("functional_dependency", { a: "level", b: "pay" }).reason).toMatch(/2–50 distinct/);
  });
});

describe("threshold_dependency", () => {
  it("finds the cut point that decides a two-value rating", () => {
    const out = run("threshold_dependency", { x: "rise", y: "rating" });
    expect(out.hits).toHaveLength(1);
    expect(out.measures).toMatchObject({ cut_1: 20, hits: 1 });
  });

  it("finds every cut of a three-band category", () => {
    expect(run("threshold_dependency", { x: "rise", y: "band" }).measures).toMatchObject({
      cut_1: 15,
      cut_2: 21,
    });
  });

  it("passes when the ranges overlap", () => {
    expect(run("threshold_dependency", { x: "pay", y: "rating" }).hits).toEqual([]);
    expect(run("threshold_dependency", { x: "rise", y: "site" }).hits).toEqual([]);
  });

  it("is not run without 10 distinct x values, 2–10 categories or 20 rows per category", () => {
    expect(run("threshold_dependency", { x: "level", y: "rating" }).reason).toMatch(/10 distinct/);
    expect(run("threshold_dependency", { x: "rise", y: "pay" }).reason).toMatch(/2–10 values/);
    const few = columns({ x: fill(60, (i) => i), y: fill(60, (i) => (i < 50 ? "a" : "b")) });
    expect(runTool(few, "threshold_dependency", { table: "t", x: "x", y: "y" }).reason).toMatch(/20 rows/);
  });
});

describe("noise_column", () => {
  it("flags a uniform column unrelated to every other", () => {
    const out = run("noise_column", { column: "noise" });
    expect(out.hits).toHaveLength(1);
    expect(Number(out.measures.maxAbsRho)).toBeLessThan(0.1);
    expect(Number(out.measures.ksP)).toBeGreaterThan(0.05);
  });

  it("passes a bunched column and a related one", () => {
    const bunched = run("noise_column", { column: "bunched" });
    expect(bunched.hits).toEqual([]);
    expect(bunched.measures.maxAbsRho).toBeNull();
    expect(run("noise_column", { column: "pay" }).hits).toEqual([]);
  });

  it("is not run on a sequence, a short column or a low-cardinality one", () => {
    expect(run("noise_column", { column: "row" }).reason).toMatch(/row order/);
    expect(run("noise_column", { column: "level" }).reason).toMatch(/20 distinct/);
    const short = columns({ a: fill(50, (i) => (i * 7919) % 50), b: fill(50, (i) => i) });
    expect(runTool(short, "noise_column", { table: "t", column: "a" }).reason).toMatch(/300 numeric rows/);
  });

  it("compares only with the columns it is given", () => {
    const out = run("noise_column", { column: "noise", among: ["noise", "pay", "rise"] });
    expect(out.measures.compared).toBe(2);
  });
});

describe("collinear_pair", () => {
  it("flags a near-interchangeable pair and passes an unrelated one", () => {
    const out = run("collinear_pair", { a: "pay", b: "pay_annual" });
    expect(out.hits).toHaveLength(1);
    expect(Number(out.measures.rho)).toBeGreaterThanOrEqual(0.9);
    expect(run("collinear_pair", { a: "pay", b: "noise" }).hits).toEqual([]);
  });

  it("is not run on too few rows or a constant column", () => {
    const small = columns({ a: [1, 2, 3], b: [1, 2, 3], c: [5, 5, 5] });
    expect(runTool(small, "collinear_pair", { table: "t", a: "a", b: "b" }).applicable).toBe(false);
    const flat = columns({ a: fill(20, (i) => i), c: fill(20, () => 5) });
    expect(runTool(flat, "collinear_pair", { table: "t", a: "a", b: "c" }).reason).toMatch(/single value/);
  });
});

describe("spearman_bh and outliers", () => {
  it("still reports related pairs, now for up to 60 columns", () => {
    const out = run("spearman_bh", { columns: ["pay", "pay_annual", "noise"] });
    expect(out.hits.map((h) => h.where)).toEqual(["t.pay ~ pay_annual"]);
    expect(Number(out.measures["pay~pay_annual"])).toBeGreaterThan(0.9);
  });

  it("shows the 10 most extreme outliers and keeps the true count", () => {
    const wild = columns({ v: [...fill(200, () => 50 + 10 * z()), ...fill(14, (i) => 5000 + i * 1000)] });
    const out = runTool(wild, "outliers", { table: "t", column: "v" });
    expect(out.hits).toHaveLength(10);
    expect(out.measures.hits).toBe(14);
    expect(out.hits[0]?.row).toBe(213);
  });

  it("does not run outliers on the 15-value rise column or the two-value rating", () => {
    expect(run("outliers", { column: "rise" }).reason).toBe("fewer than 20 distinct values");
    expect(run("outliers", { column: "rating" }).applicable).toBe(false);
    expect(run("outliers", { column: "pay" }).hits).toEqual([]);
  });
});
