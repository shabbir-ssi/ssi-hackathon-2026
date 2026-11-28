import { buildTable } from "@/engine/dataset/build-table";
import type { Cell, Dataset } from "@/engine/dataset/types";
import { int, isoDate, normal, pick, rng, round, type Random } from "./shared";

/**
 * A wide, long order table for the timing case (AC-45): 60 columns of every kind the checks care about.
 * One id, one date, two text references, 20 categories and 36 numbers (amounts, counts, scales, three with
 * gaps, one sum of two others, one near-copy), so every tool has real work on every row.
 */
type Make = (r: Random, row: Cell[], i: number) => Cell;

const CATEGORY_SIZES = [2, 3, 3, 4, 5, 5, 6, 8, 10, 12, 2, 3, 4, 5, 6, 7, 9, 12, 15, 18];
const amount: Make = (r) => round(Math.exp(5 + 0.9 * normal(r)), 2);
const measure: Make = (r) => round(200 + 40 * normal(r), 1);
const count: Make = (r) => int(r, 0, 60);
const scale: Make = (r) => int(r, 1, 5);
const gappy: Make = (r) => (r() < 0.08 ? null : round(1000 * r(), 2));
const repeat = (n: number, prefix: string, make: Make): [string, Make][] =>
  Array.from({ length: n }, (_, k) => [`${prefix}_${k + 1}`, make]);

/** Columns in order; a maker may read the cells already made for its row. */
const COLUMNS: [header: string, make: Make][] = [
  ["order_id", (_r, _row, i) => 100_001 + i],
  ["order_day", (r) => isoDate(r, int(r, 2023, 2026))],
  ["customer_ref", (r) => `C${int(r, 10_000, 99_999)}`],
  ["batch_ref", (r) => `B${int(r, 1, 4000)}`],
  ...CATEGORY_SIZES.map((size, k): [string, Make] => [`group_${k + 1}`, (r) => `g${int(r, 1, size)}`]),
  ...repeat(10, "amount", amount),
  ...repeat(8, "measure", measure),
  ...repeat(7, "count", count),
  ...repeat(5, "scale", scale),
  ...repeat(3, "partial", gappy),
  ["net", amount],
  ["tax", (r, row) => round(Number(row.at(-1)) * pick(r, [0, 0.05, 0.2]), 2)],
  ["gross", (_r, row) => round(Number(row.at(-2)) + Number(row.at(-1)), 2)],
];

export function wideOrders(rows: number, seed = 1): Dataset {
  const r = rng(seed);
  const data = Array.from({ length: rows }, (_, i) => {
    const row: Cell[] = [];
    for (const [, make] of COLUMNS) row.push(make(r, row, i));
    return row;
  });
  const table = buildTable({
    id: "orders",
    origin: "orders.csv",
    headers: COLUMNS.map(([header]) => header),
    rows: data,
    locator: { kind: "line", headerLine: 1 },
  });
  return { sha256: "", format: "csv", tables: [table] };
}
