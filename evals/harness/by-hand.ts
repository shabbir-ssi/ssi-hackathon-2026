import { readFileSync } from "node:fs";

/**
 * Answers computed from a raw CSV with plain arithmetic, never the engine: what the analysis block of an
 * audit is compared with (AC-43). The files read here have no quoted cells.
 */
export interface PlainCsv {
  header: string[];
  rows: string[][];
  column: (name: string) => string[];
}

export function readPlainCsv(path: string): PlainCsv {
  const lines = readFileSync(path, "utf8").trim().split("\n");
  const [header = [], ...rows] = lines.map((line) => line.split(","));
  return { header, rows, column: (name) => rows.map((r) => r[header.indexOf(name)] ?? "") };
}

const Z = 1.959963984540054;
const MIN_GROUP = 5;

/** Wilson 95% score interval, written out from the textbook formula. */
export function wilsonByHand(k: number, n: number): { low: number; high: number } {
  const p = k / n;
  const half = Z * Math.sqrt((p * (1 - p)) / n + (Z * Z) / (4 * n * n));
  const scale = 1 + (Z * Z) / n;
  return { low: (p + (Z * Z) / (2 * n) - half) / scale, high: (p + (Z * Z) / (2 * n) + half) / scale };
}

export interface GroupByHand {
  value: string;
  n: number;
  rate: number;
  low: number;
  high: number;
}

/** The rate of `positive` rows in every group of a column, in text order; groups under 5 rows left out. */
export function ratesByHand(values: readonly string[], positive: readonly boolean[]): GroupByHand[] {
  return [...new Set(values)].sort().flatMap((value) => {
    const n = values.filter((v) => v === value).length;
    const k = values.filter((v, r) => v === value && positive[r]).length;
    return n >= MIN_GROUP ? [{ value, n, rate: k / n, ...wilsonByHand(k, n) }] : [];
  });
}

const round = (x: number) => Math.round(x * 1e12) / 1e12;

/** A group as a comparable row: exact count and rate, interval ends to 12 decimals. */
export const groupRow = (g: GroupByHand) => [g.value, g.n, g.rate, round(g.low), round(g.high)];

/** The median of numbers, by sorting. */
export function medianByHand(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  return sorted.length % 2 === 0
    ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
    : (sorted[Math.floor(mid)] ?? 0);
}
