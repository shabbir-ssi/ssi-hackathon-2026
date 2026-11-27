import type { Cell } from "@/engine/dataset/types";
import {
  csv,
  ERROR_CODES,
  int,
  money,
  pick,
  rng,
  sample,
  workbook,
  type Case,
  type Defect,
  type Plant,
} from "./shared";

/** Spreadsheet defects: truncation, error values, hard-coded constants, inconsistent formulas, short ranges. */

const SHEET = "Model";

/** A line-item sheet: A item, B quantity, C unit price, D amount (= B × C as a formula). */
function lineItems(seed: number, n: number) {
  const r = rng(seed);
  const rows: Cell[][] = [["item", "quantity", "unit_price", "amount"]];
  for (let i = 0; i < n; i += 1) rows.push([`Item ${i + 1}`, int(r, 1, 40), money(r, 2, 90), null]);
  return { r, rows };
}

const qty = (rows: Cell[][], row: number) => Number(rows[row - 1]?.[1] ?? 0);
const price = (rows: Cell[][], row: number) => Number(rows[row - 1]?.[2] ?? 0);

export const formatLimitTruncation: Defect = {
  tool: "format_limit_truncation",
  args: { table: "export" },
  make(seed, dirty) {
    const r = rng(seed);
    const n = dirty ? 65_535 : 60_000 + int(r, 0, 5_000);
    const rows = Array.from({ length: n }, (_, i) => [i + 1, money(r, 1, 500)]);
    const plants: Plant[] = dirty ? [{ where: "export, row 65536" }] : [];
    return { bytes: csv(["id", "amount"], rows), fileName: "export.csv", plants };
  },
};

export const errorValues: Defect = {
  tool: "error_values",
  args: {},
  make(seed, dirty) {
    const { r, rows } = lineItems(seed, 30);
    const broken = dirty ? sample(r, 2, 32, int(r, 1, 4)) : [];
    const codes = Object.keys(ERROR_CODES).map(Number);
    const errors = Object.fromEntries(broken.map((row) => [`D${row}`, pick(r, codes)]));
    const formulas = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => i + 2)
        .filter((row) => !broken.includes(row))
        .map((row) => [`D${row}`, { f: `B${row}*C${row}`, v: qty(rows, row) * price(rows, row) }]),
    );
    const plants = broken.map((row) => ({ sheet: SHEET, cell: `D${row}` }));
    return { bytes: workbook([{ name: SHEET, rows, formulas, errors }]), fileName: "model.xlsx", plants };
  },
};

export const hardcodedConstant: Defect = {
  tool: "hardcoded_constant",
  args: {},
  make(seed, dirty) {
    const { r, rows } = lineItems(seed, 25);
    const planted = dirty ? sample(r, 2, 27, int(r, 1, 3)) : [];
    const formulas = Object.fromEntries(
      rows.slice(1).map((_, i) => {
        const row = i + 2;
        const base = qty(rows, row) * price(rows, row);
        return planted.includes(row)
          ? [`D${row}`, { f: `B${row}*C${row}*${pick(r, ["1.2", "1.175", "0.85", "12"])}`, v: base * 1.2 }]
          : [`D${row}`, { f: `ROUND(B${row}*C${row},2)`, v: base }];
      }),
    );
    const plants = planted.map((row) => ({ sheet: SHEET, cell: `D${row}` }));
    return { bytes: workbook([{ name: SHEET, rows, formulas }]), fileName: "model.xlsx", plants };
  },
};

export const inconsistentFormula: Defect = {
  tool: "inconsistent_formula",
  args: {},
  make(seed, dirty) {
    const { r, rows } = lineItems(seed, 20);
    const planted = dirty ? sample(r, 3, 21, int(r, 1, 2)) : [];
    const formulas: Record<string, { f: string; v: number }> = {};
    for (let row = 2; row <= 21; row += 1) {
      const f = planted.includes(row)
        ? pick(r, [`B${row}*C${row - 1}`, `B${row}+C${row}`, `B${row}*C${row}*2`])
        : `B${row}*C${row}`;
      formulas[`D${row}`] = { f, v: qty(rows, row) * price(rows, row) };
    }
    rows.push(["Total", null, null, null]);
    formulas.D22 = { f: "SUM(D2:D21)", v: 0 };
    const plants = planted.map((row) => ({ sheet: SHEET, cell: `D${row}` }));
    return { bytes: workbook([{ name: SHEET, rows, formulas }]), fileName: "model.xlsx", plants };
  },
};

export const rangeOmitsAdjacent: Defect = {
  tool: "range_omits_adjacent",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const n = int(r, 8, 30);
    const rows: Cell[][] = [
      ["month", "revenue"],
      ...Array.from({ length: n }, (_, i) => [`M${i + 1}`, money(r, 1000, 9000)]),
    ];
    const last = n + 1;
    const range = !dirty ? `B2:B${last}` : pick(r, [`B2:B${last - 1}`, `B3:B${last}`]);
    rows.push(["Total", null]);
    const formulas = { [`B${last + 1}`]: { f: `SUM(${range})`, v: 0 } };
    const plants: Case["plants"] = dirty ? [{ sheet: SHEET, cell: `B${last + 1}` }] : [];
    return { bytes: workbook([{ name: SHEET, rows, formulas }]), fileName: "model.xlsx", plants };
  },
};
