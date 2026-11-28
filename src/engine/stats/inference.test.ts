import assert from "node:assert";
import { describe, expect, it } from "vitest";
import { fill, random } from "../tools/fixtures";
import { ranks } from "./basic";
import { bhAdjust, benjaminiHochberg, spearman } from "./correlation";
import { chiSquareUpper, gammaQ } from "./distributions";
import { chiSquare, kolmogorovQ, ksUniform, wilson } from "./inference";
import { rankColumn, spearmanRanked } from "./rank-correlation";

describe("chi-square", () => {
  it("matches tabled critical values", () => {
    expect(chiSquareUpper(3.841458820694124, 1)).toBeCloseTo(0.05, 10);
    expect(chiSquareUpper(5.991464547107979, 2)).toBeCloseTo(0.05, 10);
    expect(chiSquareUpper(9.487729036781154, 4)).toBeCloseTo(0.05, 10);
    expect(chiSquareUpper(23.209251158954356, 10)).toBeCloseTo(0.01, 10);
    expect(gammaQ(1, 3.5)).toBeCloseTo(Math.exp(-3.5), 12);
    expect(gammaQ(2, 0)).toBe(1);
  });

  it("tests a 2 × 2 table: [[10, 20], [30, 40]] → χ² = 50/63", () => {
    const result = chiSquare([
      [10, 20],
      [30, 40],
    ]);
    assert(result.applicable);
    expect(result.statistic).toBeCloseTo(50 / 63, 12);
    expect(result.df).toBe(1);
    expect(result.p).toBeCloseTo(0.3729984836134872, 10);
  });

  it("tests a 2 × 3 table: χ² = 16.8 on 2 degrees of freedom", () => {
    const result = chiSquare([
      [12, 18, 30],
      [28, 22, 10],
    ]);
    assert(result.applicable);
    expect(result.statistic).toBeCloseTo(16.8, 10);
    expect(result.df).toBe(2);
    expect(result.p).toBeCloseTo(Math.exp(-8.4), 12);
  });

  it("drops empty rows and columns and refuses a table with one row", () => {
    const padded = chiSquare([
      [10, 0, 20],
      [0, 0, 0],
      [30, 0, 40],
    ]);
    assert(padded.applicable);
    expect(padded.statistic).toBeCloseTo(50 / 63, 12);
    expect(chiSquare([[5, 5]]).applicable).toBe(false);
  });
});

describe("Kolmogorov–Smirnov against a uniform spread", () => {
  it("matches the tabled Kolmogorov critical values", () => {
    expect(kolmogorovQ(1.2238)).toBeCloseTo(0.1, 4);
    expect(kolmogorovQ(1.3581)).toBeCloseTo(0.05, 4);
    expect(kolmogorovQ(1.6276)).toBeCloseTo(0.01, 4);
    expect(kolmogorovQ(0.1)).toBe(1);
  });

  it("computes D by hand: 0, 1, 2, 3, 10 on [0, 10] → D = 0.5", () => {
    const result = ksUniform([10, 0, 2, 1, 3]);
    assert(result.applicable);
    expect(result.d).toBeCloseTo(0.5, 12);
    expect(result.p).toBeCloseTo(kolmogorovQ((Math.sqrt(5) + 0.12 + 0.11 / Math.sqrt(5)) * 0.5), 12);
  });

  it("accepts an even spread and rejects a bunched one", () => {
    const even = ksUniform(fill(1000, (i) => i));
    const next = random(3);
    const bunched = ksUniform(fill(1000, () => next() ** 3));
    assert(even.applicable && bunched.applicable);
    expect(even.p).toBeGreaterThan(0.99);
    expect(bunched.p).toBeLessThan(0.001);
    expect(ksUniform([4, 4, 4]).applicable).toBe(false);
  });
});

describe("Wilson interval", () => {
  it("matches known 95% intervals", () => {
    expect(wilson(5, 10).low).toBeCloseTo(0.236593090512564, 12);
    expect(wilson(5, 10).high).toBeCloseTo(0.763406909487436, 12);
    expect(wilson(0, 10)).toEqual({ low: 0, high: expect.closeTo(0.2775327998628892, 12) });
    expect(wilson(81, 263).low).toBeCloseTo(0.2552885198782742, 12);
    expect(wilson(81, 263).high).toBeCloseTo(0.36620957698280004, 12);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });
});

describe("Benjamini–Hochberg adjusted p-values", () => {
  it("adjusts and agrees with the step-up decision", () => {
    const p = [0.01, 0.04, 0.03, 0.5];
    expect(bhAdjust(p)).toEqual([
      0.04,
      expect.closeTo(0.04 * (4 / 3), 12),
      expect.closeTo(0.04 * (4 / 3), 12),
      0.5,
    ]);
    expect(bhAdjust(p).map((q) => q <= 0.05)).toEqual(benjaminiHochberg(p));
    expect(bhAdjust([])).toEqual([]);
  });
});

describe("ranked Spearman", () => {
  const next = random(11);
  const x = fill(300, () => Math.round(next() * 40));
  const y = x.map((v) => v + Math.round(next() * 30));
  const typed = (values: (number | null)[]) => Float64Array.from(values.map((v) => v ?? Number.NaN));

  it("equals the plain Spearman on complete columns, ties included", () => {
    const fast = spearmanRanked(rankColumn(typed(x)), rankColumn(typed(y)));
    const plain = spearman(x, y);
    expect(fast.rho).toBeCloseTo(plain.rho, 12);
    expect(fast.p).toBeCloseTo(plain.p, 12);
    expect(fast.n).toBe(300);
    expect(new Set(ranks(x)).size).toBeLessThan(300);
  });

  it("uses only the rows where both columns hold a number", () => {
    const gappy = x.map((v, i) => (i % 9 === 0 ? null : v));
    const holes = y.map((v, i) => (i % 14 === 0 ? null : v));
    const keep = x.flatMap((_, i) => (i % 9 === 0 || i % 14 === 0 ? [] : [i]));
    const fast = spearmanRanked(rankColumn(typed(gappy)), rankColumn(typed(holes)));
    const plain = spearman(
      keep.map((i) => x[i] ?? 0),
      keep.map((i) => y[i] ?? 0),
    );
    expect(fast.n).toBe(keep.length);
    expect(fast.rho).toBeCloseTo(plain.rho, 12);
    expect(fast.p).toBeCloseTo(plain.p, 12);
  });

  it("has no correlation to report for a constant column", () => {
    expect(spearmanRanked(rankColumn(typed(x)), rankColumn(typed(x.map(() => 5)))).rho).toBeNaN();
  });
});
