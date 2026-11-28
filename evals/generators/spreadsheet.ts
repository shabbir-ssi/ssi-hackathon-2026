import type { Cell } from "@/engine/dataset/types";
import { csv, ERROR_TEXTS, int, money, pick, rng, sample, type Defect, type Plant } from "./shared";

/** Spreadsheet-export defects in real CSV files: truncation at a format's row limit and error values. */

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

/** A sheet saved as CSV writes the error text (#REF!, #N/A …) where a formula failed. */
export const errorValues: Defect = {
  tool: "error_values",
  args: {},
  make(seed, dirty) {
    const r = rng(seed);
    const rows: Cell[][] = Array.from({ length: 30 }, (_, i) => {
      const q = int(r, 1, 40);
      const p = money(r, 2, 90);
      return [`Item ${i + 1}`, q, p, Math.round(q * p * 100) / 100];
    });
    const broken = dirty ? sample(r, 0, 30, int(r, 1, 4)) : [];
    for (const row of broken) (rows[row] as Cell[])[3] = pick(r, ERROR_TEXTS);
    const plants = broken.map((row) => ({ row, column: "amount" }));
    return { bytes: csv(["item", "quantity", "unit_price", "amount"], rows), fileName: "model.csv", plants };
  },
};
