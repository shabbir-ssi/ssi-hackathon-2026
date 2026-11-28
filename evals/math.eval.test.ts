import { afterAll, describe, expect, it } from "vitest";
import { autocorrelation1, mean, sd } from "@/engine/stats/basic";
import { chiSquareUpper } from "@/engine/stats/distributions";
import { chiSquare, kolmogorovQ, ksUniform, wilson } from "@/engine/stats/inference";
import { ols, polynomialDesign } from "@/engine/stats/regression";
import { skewness } from "@/engine/stats/shape";
import { lre, readRegression, readUnivariate } from "./nist";
import { writeResult, type SuiteResult } from "./record";

/** T-5 (AC-5): engine statistics match NIST certified values to ≥ 9 significant digits. */
const MIN_DIGITS = 9;

/**
 * The only values held to a lower floor, each limited by its data rather than the engine (docs/evals.md).
 * NumAcc4's inputs (10000000.x) are not exact in double precision. Wampler4/5 are NIST "higher difficulty"
 * degree-5 fits whose low-order coefficients carry certified standard errors of 1e5–1e7 against values near
 * 1; published reliability studies find 7–8 and 5–6 digits there for double-precision packages.
 * Matched by prefix: "Wampler4 B" covers every Wampler4 coefficient but not its residual SD or R².
 */
const FLOORS: [prefix: string, digits: number][] = [
  ["NumAcc4 sd", 8],
  ["Wampler4 B", 7],
  ["Wampler5 B", 5],
];
const floor = (key: string) => FLOORS.find(([prefix]) => key.startsWith(prefix))?.[1] ?? MIN_DIGITS;
const cases: SuiteResult["cases"] = [];

function check(name: string, pairs: [string, number, number][]): void {
  const digits = pairs.map(([label, estimate, certified]) => [label, lre(estimate, certified)] as const);
  const passed = digits.every(([label, d]) => d >= floor(`${name} ${label}`));
  cases.push({ name, passed, detail: digits.map(([l, d]) => `${l} ${d.toFixed(1)}`).join(" · ") });
  for (const [label, d] of digits)
    expect(d, `${name} ${label}`).toBeGreaterThanOrEqual(floor(`${name} ${label}`));
}

const UNIVARIATE = [
  "PiDigits",
  "Lottery",
  "Lew",
  "Mavro",
  "Michelso",
  "NumAcc1",
  "NumAcc2",
  "NumAcc3",
  "NumAcc4",
];

// Filip (10th-degree polynomial) is left out: NIST notes it needs more than double precision.
const REGRESSION: { name: string; design: (x: number[][]) => number[][]; intercept: boolean }[] = [
  {
    name: "Norris",
    design: (x) =>
      polynomialDesign(
        x.map((r) => r[0] ?? 0),
        1,
      ),
    intercept: true,
  },
  {
    name: "Pontius",
    design: (x) =>
      polynomialDesign(
        x.map((r) => r[0] ?? 0),
        2,
      ),
    intercept: true,
  },
  {
    name: "NoInt1",
    design: (x) =>
      polynomialDesign(
        x.map((r) => r[0] ?? 0),
        1,
        false,
      ),
    intercept: false,
  },
  {
    name: "NoInt2",
    design: (x) =>
      polynomialDesign(
        x.map((r) => r[0] ?? 0),
        1,
        false,
      ),
    intercept: false,
  },
  { name: "Longley", design: (x) => x.map((r) => [1, ...r]), intercept: true },
  ...[1, 2, 3, 4, 5].map((i) => ({
    name: `Wampler${i}`,
    design: (x: number[][]) =>
      polynomialDesign(
        x.map((r) => r[0] ?? 0),
        5,
      ),
    intercept: true,
  })),
];

describe("NIST StRD univariate summary statistics", () => {
  it.each(UNIVARIATE)("%s", (name) => {
    const data = readUnivariate(name);
    check(name, [
      ["mean", mean(data.values), data.mean],
      ["sd", sd(data.values), data.sd],
      ["r(1)", autocorrelation1(data.values), data.r1],
    ]);
  });
});

describe("NIST StRD linear regression", () => {
  it.each(REGRESSION)("$name", ({ name, design, intercept }) => {
    const data = readRegression(name);
    const fit = ols(design(data.x), data.y, intercept);
    check(name, [
      ...data.coefficients.map((c, i): [string, number, number] => [
        `B${i}`,
        fit.coefficients[i] ?? Number.NaN,
        c,
      ]),
      ["residual sd", fit.residualSd, data.residualSd],
      ["R²", fit.rSquared, data.rSquared],
    ]);
  });
});

/**
 * Amendment A1 (§10.5): the statistics behind the discovery tools, against answers worked out away from
 * the engine: the spreadsheet SKEW documentation example, tabled chi-square and Kolmogorov critical values,
 * and closed forms (a 2-degree-of-freedom chi-square tail is exp(−x/2); a 1-degree one is erfc(√(x/2))).
 */
const need = <T extends { applicable: boolean }>(result: T): Extract<T, { applicable: true }> => {
  if (!result.applicable) throw new Error("the statistic did not apply");
  return result as Extract<T, { applicable: true }>;
};

describe("known answers for the A1 statistics", () => {
  it("skewness", () => {
    check("skewness", [
      ["SKEW(3,4,5,2,3,4,5,6,4,7)", skewness([3, 4, 5, 2, 3, 4, 5, 6, 4, 7]), 0.3595430714067973],
    ]);
  });

  it("chi-square for a table", () => {
    const two = need(
      chiSquare([
        [10, 20],
        [30, 40],
      ]),
    );
    const three = need(
      chiSquare([
        [12, 18, 30],
        [28, 22, 10],
      ]),
    );
    check("chi-square", [
      ["2×2 statistic", two.statistic, 50 / 63],
      ["2×2 p", two.p, 0.3729984836134872],
      ["2×3 statistic", three.statistic, 16.8],
      ["2×3 p", three.p, Math.exp(-8.4)],
      ["critical 3.8415 (1 df)", chiSquareUpper(3.841458820694124, 1), 0.05],
      ["critical 9.4877 (4 df)", chiSquareUpper(9.487729036781154, 4), 0.05],
      ["critical 23.2093 (10 df)", chiSquareUpper(23.209251158954356, 10), 0.01],
    ]);
  });

  it("Kolmogorov–Smirnov against a uniform spread", () => {
    const hand = need(ksUniform([0, 1, 2, 3, 10]));
    const grid = need(ksUniform([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    check("KS uniform", [
      ["D of 0,1,2,3,10", hand.d, 0.5],
      ["p of 0,1,2,3,10", hand.p, 0.11084033741322809],
      ["D of 0..9", grid.d, 0.1],
      ["Q(1.3581)", kolmogorovQ(1.3581), 0.0499996304316674],
      ["Q(1.0)", kolmogorovQ(1), 0.26999967167735456],
    ]);
  });

  it("Wilson 95% interval", () => {
    check("Wilson interval", [
      ["5/10 low", wilson(5, 10).low, 0.236593090512564],
      ["5/10 high", wilson(5, 10).high, 0.763406909487436],
      ["0/10 high", wilson(0, 10).high, 0.2775327998628892],
      ["81/263 low", wilson(81, 263).low, 0.2552885198782742],
      ["81/263 high", wilson(81, 263).high, 0.36620957698280004],
    ]);
  });
});

afterAll(() => {
  const passed = cases.every((c) => c.passed);
  writeResult({
    suite: "math",
    passed,
    summary: `${cases.filter((c) => c.passed).length}/${cases.length} NIST datasets and known answers at ≥ ${MIN_DIGITS} significant digits (data-limited floors in docs/evals.md)`,
    cases,
  });
});
