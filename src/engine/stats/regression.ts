import { mean, sum } from "./basic";

/**
 * Ordinary least squares by Householder QR with column scaling (accurate on ill-conditioned designs such
 * as NIST's Longley and Wampler sets). Used for context only, never as a finding on its own.
 */
export interface OlsResult {
  coefficients: number[];
  residualSd: number;
  rSquared: number;
}

type Matrix = number[][];

function scaleColumns(x: Matrix): { scaled: Matrix; scales: number[] } {
  const p = x[0]?.length ?? 0;
  const scales = Array.from({ length: p }, (_, j) => Math.sqrt(sum(x.map((row) => (row[j] ?? 0) ** 2))) || 1);
  return { scaled: x.map((row) => row.map((v, j) => v / (scales[j] ?? 1))), scales };
}

/** Applies one Householder reflection to columns k.. of `a` and to `y`. */
function reflect(a: Matrix, y: number[], k: number): void {
  const column = a.slice(k).map((row) => row[k] ?? 0);
  const norm = Math.sqrt(sum(column.map((v) => v * v)));
  if (norm === 0) return;
  const alpha = (column[0] ?? 0) > 0 ? -norm : norm;
  const v = [...column];
  v[0] = (v[0] ?? 0) - alpha;
  const vv = sum(v.map((e) => e * e));
  const apply = (get: (i: number) => number, set: (i: number, value: number) => void) => {
    const dot = sum(v.map((e, i) => e * get(i)));
    v.forEach((e, i) => set(i, get(i) - (2 * e * dot) / vv));
  };
  for (let j = k; j < (a[0]?.length ?? 0); j += 1) {
    apply(
      (i) => a[k + i]?.[j] ?? 0,
      (i, value) => ((a[k + i] as number[])[j] = value),
    );
  }
  apply(
    (i) => y[k + i] ?? 0,
    (i, value) => (y[k + i] = value),
  );
}

function backSubstitute(r: Matrix, y: number[], p: number): number[] {
  const b = new Array<number>(p).fill(0);
  for (let i = p - 1; i >= 0; i -= 1) {
    const rest = sum(
      Array.from({ length: p - i - 1 }, (_, k) => (r[i]?.[i + k + 1] ?? 0) * (b[i + k + 1] ?? 0)),
    );
    b[i] = ((y[i] ?? 0) - rest) / (r[i]?.[i] ?? 1);
  }
  return b;
}

/** One least-squares solve by column-scaled Householder QR. */
function solve(x: Matrix, y: readonly number[]): number[] {
  const p = x[0]?.length ?? 0;
  const { scaled, scales } = scaleColumns(x);
  const work = [...y];
  for (let k = 0; k < p; k += 1) reflect(scaled, work, k);
  return backSubstitute(scaled, work, p).map((b, j) => b / (scales[j] ?? 1));
}

function residuals(x: Matrix, y: readonly number[], b: readonly number[]): number[] {
  return y.map((v, i) => sum([v, ...(x[i] ?? []).map((e, j) => -e * (b[j] ?? 0))]));
}

/**
 * Fits y on the design matrix `x` (add a column of ones yourself for an intercept). One step of iterative
 * refinement re-solves for the residual, recovering the digits ill-conditioned designs lose.
 */
export function ols(x: Matrix, y: readonly number[], hasIntercept: boolean): OlsResult {
  const n = y.length;
  const p = x[0]?.length ?? 0;
  const first = solve(x, y);
  const correction = solve(x, residuals(x, y, first));
  const coefficients = first.map((b, j) => b + (correction[j] ?? 0));
  const sse = sum(residuals(x, y, coefficients).map((v) => v * v));
  const yMean = mean(y);
  const sst = hasIntercept ? sum(y.map((v) => (v - yMean) ** 2)) : sum(y.map((v) => v * v));
  return { coefficients, residualSd: Math.sqrt(sse / (n - p)), rSquared: 1 - sse / sst };
}

/** Design matrix for a polynomial of the given degree in x, with or without an intercept column. */
export function polynomialDesign(x: readonly number[], degree: number, intercept = true): Matrix {
  const start = intercept ? 0 : 1;
  return x.map((v) => Array.from({ length: degree - start + 1 }, (_, k) => v ** (k + start)));
}
