import assert from "node:assert";
import { describe, expect, it } from "vitest";
import { fill, normal, random } from "../tools/fixtures";
import { shapeOutliers } from "./outliers";
import { skewness } from "./shape";

/** T-37 (AC-37): the outlier method follows the column's shape, and low-cardinality columns are not run. */
const z = normal(random(7));
const skewed = fill(500, () => Math.round(Math.exp(8 + 0.8 * z()) * 100) / 100);

describe("skewness", () => {
  it("matches the spreadsheet SKEW known answer", () => {
    expect(skewness([3, 4, 5, 2, 3, 4, 5, 6, 4, 7])).toBeCloseTo(0.359543071, 8);
  });

  it("is zero for a symmetric sample and undefined without spread", () => {
    expect(skewness([1, 2, 3, 4, 5])).toBeCloseTo(0, 12);
    expect(skewness([2, 2, 2])).toBeNaN();
    expect(skewness([1, 2])).toBeNaN();
  });
});

describe("shape-based outliers", () => {
  it("flags nothing in a right-skewed positive column (fences on the log scale)", () => {
    const result = shapeOutliers(skewed);
    assert(result.applicable);
    expect(skewness(skewed)).toBeGreaterThan(1);
    expect(result.method).toBe("fences on log(x)");
    expect(result.flagged).toEqual([]);
  });

  it("flags one planted value ten times the maximum", () => {
    const result = shapeOutliers([...skewed, Math.max(...skewed) * 10]);
    assert(result.applicable);
    expect(result.flagged).toEqual([skewed.length]);
  });

  it("does not run on a bounded scale or a two-value rating", () => {
    const scale = shapeOutliers(fill(600, (i) => 11 + (i % 15)));
    const rating = shapeOutliers(fill(600, (i) => (i % 7 === 0 ? 4 : 3)));
    assert(!scale.applicable && !rating.applicable);
    expect(scale.reason).toBe("fewer than 20 distinct values");
    expect(rating.reason).toBe("fewer than 20 distinct values");
    expect(shapeOutliers([1, 2, 3]).applicable).toBe(false);
  });

  it("uses plain fences on a symmetric column and catches a far-out value", () => {
    const even = fill(200, () => 50 + 10 * z());
    const clean = shapeOutliers(even);
    const dirty = shapeOutliers([...even, 500]);
    assert(clean.applicable && dirty.applicable);
    expect(clean.method).toBe("fences on x");
    expect(clean.flagged).toEqual([]);
    expect(dirty.flagged).toEqual([200]);
  });

  it("uses log(1 + x) when a skewed column holds zeros, and the modified z-score when it holds negatives", () => {
    const withZeros = shapeOutliers([0, 0, ...skewed]);
    const withNegatives = shapeOutliers([-5, ...skewed]);
    assert(withZeros.applicable && withNegatives.applicable);
    expect(withZeros.method).toBe("fences on log(1 + x)");
    expect(withNegatives.method).toBe("modified_z");
  });

  it("does not run when more than half the values are equal", () => {
    const sparse = shapeOutliers([...fill(100, () => 0), ...fill(30, (i) => (i + 1) * 1000)]);
    assert(!sparse.applicable);
    expect(sparse.reason).toMatch(/IQR is 0/);
  });
});
