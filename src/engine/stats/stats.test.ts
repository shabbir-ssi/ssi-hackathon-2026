import assert from "node:assert";
import { describe, expect, it } from "vitest";
import { mad, mean, median, numbers, quantile, ranks, sd, sum, variance } from "./basic";
import { benford } from "./benford";
import { benjaminiHochberg, pearson, spearman } from "./correlation";
import { hypergeometric, logGamma, normalCdf, normalTwoSided, tTwoSided } from "./distributions";
import { fisherExact } from "./fisher";
import { modifiedZ, tukeyFences } from "./outliers";
import { ols, polynomialDesign } from "./regression";
import { mannKendall, pettitt, theilSen } from "./trend";

const range = (n: number, f: (i: number) => number = (i) => i) => Array.from({ length: n }, (_, i) => f(i));

describe("basic statistics", () => {
  it("keeps only finite numbers", () => {
    expect(numbers([1, "2", null, Number.NaN, 3, true])).toEqual([1, 3]);
  });

  it("sums without losing small terms next to large ones", () => {
    expect(sum([1e16, 1, -1e16])).toBe(1);
  });

  it("computes mean, variance and sd", () => {
    expect(mean([2, 4, 4, 4, 5, 5, 7, 9])).toBe(5);
    expect(variance([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(32 / 7, 12);
    expect(sd([1])).toBeNaN();
  });

  it("interpolates quantiles like R type 7", () => {
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(median([5, 1, 3])).toBe(3);
    expect(mad([1, 1, 2, 2, 4, 6, 9])).toBe(1);
  });

  it("averages tied ranks", () => {
    expect(ranks([10, 20, 20, 30])).toEqual([1, 2.5, 2.5, 4]);
  });
});

describe("distributions", () => {
  it("matches tabled values", () => {
    expect(logGamma(5)).toBeCloseTo(Math.log(24), 12);
    expect(normalCdf(1.96)).toBeCloseTo(0.9750021, 6);
    expect(normalTwoSided(1.96)).toBeCloseTo(0.0499958, 6);
    expect(tTwoSided(2.228, 10)).toBeCloseTo(0.05, 3);
    expect(hypergeometric(1, 4, 2, 2)).toBeCloseTo(4 / 6, 12);
  });
});

describe("Fisher's exact test", () => {
  it("matches the two-sided p for a balanced 2×2 table", () => {
    expect(fisherExact(3, 1, 1, 3)).toBeCloseTo(0.4857142857, 9);
  });

  it("is 1 when the table shows no association", () => {
    expect(fisherExact(2, 2, 2, 2)).toBeCloseTo(1, 12);
  });
});

describe("outliers", () => {
  const values = [1, 2, 3, 4, 100, 2, 3, 1, 2, 3];

  it("modified z flags the extreme value", () => {
    const result = modifiedZ(values);
    assert.ok(result.applicable);
    expect(result.flagged).toEqual([4]);
  });

  it("Tukey fences flag the extreme value", () => {
    const result = tukeyFences(values);
    assert.ok(result.applicable);
    expect(result.flagged).toEqual([4]);
  });

  it("refuses small samples and zero spread instead of guessing", () => {
    expect(modifiedZ([1, 2, 3]).applicable).toBe(false);
    expect(modifiedZ(range(10, () => 7)).applicable).toBe(false);
  });
});

describe("trend tests", () => {
  it("Mann-Kendall on a strictly rising series", () => {
    const result = mannKendall(range(10, (i) => i + 1));
    assert.ok(result.applicable);
    expect(result.s).toBe(45);
    expect(result.z).toBeCloseTo(44 / Math.sqrt(125), 9);
    expect(result.p).toBeLessThan(0.001);
    expect(result.direction).toBe("up");
  });

  it("Mann-Kendall needs eight points", () => {
    expect(mannKendall([1, 2, 3]).applicable).toBe(false);
  });

  it("Theil-Sen ignores a single outlier", () => {
    const y = range(11, (i) => 2 * i + 1);
    y[5] = 1000;
    expect(theilSen(y).slope).toBe(2);
    expect(theilSen(y).intercept).toBe(1);
  });

  it("Pettitt finds a level shift", () => {
    const series = [...range(10, (i) => 1 + (i % 2)), ...range(10, (i) => 11 + (i % 2))];
    const result = pettitt(series);
    assert.ok(result.applicable);
    expect(result.changeAfter).toBe(10);
    expect(result.p).toBeLessThan(0.01);
  });
});

describe("correlation", () => {
  it("Pearson is 1 for a perfect line", () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
  });

  it("Spearman uses ranks with ties", () => {
    expect(spearman([1, 2, 3, 4, 5], [5, 6, 7, 8, 7]).rho).toBeCloseTo(0.820782681668123, 12);
  });

  it("Benjamini-Hochberg controls the false discovery rate", () => {
    expect(benjaminiHochberg([0.01, 0.04, 0.03, 0.005])).toEqual([true, true, true, true]);
    expect(benjaminiHochberg([0.01, 0.2, 0.03])).toEqual([true, false, true]);
  });
});

describe("regression", () => {
  it("recovers an exact line", () => {
    const x = [0, 1, 2, 3, 4];
    const fit = ols(
      polynomialDesign(x, 1),
      x.map((v) => 2 * v + 1),
      true,
    );
    expect(fit.coefficients[0]).toBeCloseTo(1, 12);
    expect(fit.coefficients[1]).toBeCloseTo(2, 12);
    expect(fit.rSquared).toBeCloseTo(1, 12);
  });

  it("builds polynomial designs with and without an intercept", () => {
    expect(polynomialDesign([2], 2)).toEqual([[1, 2, 4]]);
    expect(polynomialDesign([2], 2, false)).toEqual([[2, 4]]);
  });
});

describe("Benford screening", () => {
  it("passes a log-uniform sample", () => {
    const result = benford(range(1000, (i) => 10 ** ((4 * i) / 1000)));
    assert.ok(result.applicable);
    expect(result.conformity).toBe("close conformity");
  });

  it("fails a sample with uniform first digits", () => {
    const values = range(900, (i) => ((i % 9) + 1) * 10 ** Math.floor(i / 300) + 0.5);
    const result = benford(values);
    assert.ok(result.applicable);
    expect(result.conformity).toBe("nonconformity");
  });

  it("refuses small or narrow samples", () => {
    expect(benford([1, 2, 3]).applicable).toBe(false);
    expect(benford(range(400, (i) => 100 + i / 10)).applicable).toBe(false);
  });
});
