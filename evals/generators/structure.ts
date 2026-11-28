import type { Cell } from "@/engine/dataset/types";
import { csv, int, isoDate, money, pick, rng, sample, type Defect, type Plant, type Random } from "./shared";

/**
 * Structure defects (spec §5.9.8, AC-9): a single-value column, placeholder values, one record entered
 * under two ids, and a gap in an integer id. Each file is a small staff list; the clean twin differs only
 * in the planted defect. These tools are scored on every call the audit plans, so `args` is unused.
 */
const HEADERS = ["staff_id", "site", "team", "joined", "age", "salary", "currency"];
const [ID, SITE, , JOINED, AGE, , CURRENCY] = HEADERS.map((_, i) => i);
const TABLE = "staff";

function staff(r: Random, n: number): Cell[][] {
  return Array.from({ length: n }, (_, i) => [
    1001 + i,
    pick(r, ["Leeds", "York", "Hull", "Bath"]),
    pick(r, ["Finance", "Sales", "Support", "Build", "People"]),
    isoDate(r, int(r, 2015, 2025)),
    int(r, 19, 64),
    money(r, 21_000, 96_000),
    pick(r, ["GBP", "EUR", "USD"]),
  ]);
}

const file = (rows: Cell[][], plants: Plant[]) => ({
  bytes: csv(HEADERS, rows),
  fileName: `${TABLE}.csv`,
  plants,
});
const set = (rows: Cell[][], row: number, column: number | undefined, value: Cell) => {
  (rows[row] as Cell[])[column ?? 0] = value;
};

export const constantColumn: Defect = {
  tool: "constant_column",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const rows = staff(r, int(r, 60, 240));
    if (dirty) rows.forEach((_, row) => set(rows, row, CURRENCY, "GBP"));
    return file(rows, dirty ? [{ where: `${TABLE}.currency` }] : []);
  },
};

const PLACEHOLDERS: [column: number | undefined, id: string, values: Cell[]][] = [
  [SITE, "site", ["unknown", "TBD", "?", "--", "Unknown"]],
  [JOINED, "joined", ["1900-01-01", "9999-12-31"]],
  [AGE, "age", ["?", "TBD"]],
];

export const hiddenNulls: Defect = {
  tool: "hidden_nulls",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const rows = staff(r, int(r, 80, 240));
    const plants: Plant[] = [];
    for (const [column, id, values] of dirty ? PLACEHOLDERS : []) {
      for (const row of sample(r, 0, rows.length, int(r, 1, 3))) {
        set(rows, row, column, pick(r, values));
        plants.push({ row, column: id });
      }
    }
    return file(rows, plants);
  },
};

export const duplicateIgnoringId: Defect = {
  tool: "duplicate_ignoring_id",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const rows = staff(r, int(r, 60, 240));
    const planted = dirty ? sample(r, 10, rows.length, int(r, 1, 3)) : [];
    // The same person again under a new id: every other cell copied from an earlier row.
    for (const row of planted)
      rows[row] = [(rows[row] as Cell[])[ID ?? 0] ?? null, ...(rows[int(r, 0, 9)] as Cell[]).slice(1)];
    return file(
      rows,
      planted.map((row) => ({ row, column: "staff_id" })),
    );
  },
};

export const idGaps: Defect = {
  tool: "id_gaps",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const rows = staff(r, int(r, 60, 240));
    const skips = new Set(dirty ? sample(r, 1, rows.length, int(r, 1, 4)) : []);
    let id = 1000;
    rows.forEach((_, row) => {
      id += skips.has(row) ? int(r, 2, 6) : 1;
      set(rows, row, ID, id);
    });
    return file(rows, dirty ? [{ where: `${TABLE}.staff_id` }] : []);
  },
};
