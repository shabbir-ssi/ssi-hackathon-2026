import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Reader for NIST Statistical Reference Datasets (StRD) .dat files committed in evals/fixtures/nist. */
const DIR = join(import.meta.dirname, "fixtures", "nist");
const NUM = "([-+]?\\d*\\.?\\d+(?:[Ee][-+]?\\d+)?)";

function lines(name: string): string[] {
  return readFileSync(join(DIR, `${name}.dat`), "utf8").split(/\r?\n/);
}

function dataRows(text: string[]): number[][] {
  const header = text.find((l) => /Data\s*[:(]\s*lines\s+\d+\s+to\s+\d+/.test(l)) ?? "";
  const [, from, to] = /lines\s+(\d+)\s+to\s+(\d+)/.exec(header) ?? [];
  return text
    .slice(Number(from) - 1, Number(to))
    .map((l) => l.trim().split(/\s+/).map(Number))
    .filter((row) => row.length > 0 && row.every(Number.isFinite));
}

function certified(text: string[], pattern: RegExp): number {
  for (const line of text) {
    const match = pattern.exec(line);
    if (match?.[1]) return Number(match[1]);
  }
  throw new Error(`certified value not found: ${pattern}`);
}

export interface Univariate {
  values: number[];
  mean: number;
  sd: number;
  r1: number;
}

export function readUnivariate(name: string): Univariate {
  const text = lines(name);
  return {
    values: dataRows(text).map((row) => row[0] ?? Number.NaN),
    mean: certified(text, new RegExp(`ybar:\\s*${NUM}`)),
    sd: certified(text, new RegExp(`\\bs:\\s*${NUM}`)),
    r1: certified(text, new RegExp(`r\\(1\\):\\s*${NUM}`)),
  };
}

export interface Regression {
  y: number[];
  x: number[][];
  coefficients: number[];
  residualSd: number;
  rSquared: number;
}

export function readRegression(name: string): Regression {
  const text = lines(name);
  const coefficients = text.flatMap((l) => {
    const m = new RegExp(`^\\s*B(\\d+)\\s+${NUM}\\s+${NUM}`).exec(l);
    return m ? [Number(m[2])] : [];
  });
  const rows = dataRows(text);
  return {
    y: rows.map((r) => r[0] ?? Number.NaN),
    x: rows.map((r) => r.slice(1)),
    coefficients,
    residualSd: certified(text, new RegExp(`^\\s*Standard Deviation\\s+${NUM}`)),
    rSquared: certified(text, new RegExp(`R-Squared\\s+${NUM}`)),
  };
}

/** Log relative error: how many significant digits agree (absolute error when the certified value is 0). */
export function lre(estimate: number, certifiedValue: number): number {
  const error =
    certifiedValue === 0
      ? Math.abs(estimate)
      : Math.abs(estimate - certifiedValue) / Math.abs(certifiedValue);
  return error === 0 ? 15 : Math.min(15, -Math.log10(error));
}
