import { TooLargeError } from "@/lib/errors";
import type { Dataset } from "../dataset/types";

/** Hard limits (spec §5.7). Checked in the browser before upload and again on the server. */
export const LIMITS = {
  requestBytes: 4.5 * 1024 * 1024,
  compressedBytes: 3 * 1024 * 1024,
  decompressedBytes: 80 * 1024 * 1024,
  rows: 100_000,
  columns: 500,
  sheets: 50,
  depth: 10,
  xlsxExpandedBytes: 50 * 1024 * 1024,
  xlsxEntries: 1_000,
  databaseRefuseBytes: 450 * 1024 * 1024,
} as const;

export function assertCompressedSize(bytes: number): void {
  if (bytes > LIMITS.compressedBytes) {
    throw new TooLargeError("The file is too large: compressed data must be 3 MB or less.", {
      limit: "3 MB",
    });
  }
}

export function assertSheetCount(count: number): void {
  if (count > LIMITS.sheets) {
    throw new TooLargeError(`The workbook has ${count} sheets; the limit is ${LIMITS.sheets}.`, {
      limit: "50 sheets",
    });
  }
}

/** Rows are counted across all tables; columns per table. */
export function assertDatasetLimits(dataset: Dataset): void {
  const rows = dataset.tables.reduce((sum, t) => sum + t.rows, 0);
  if (rows > LIMITS.rows) {
    throw new TooLargeError(`The file has ${rows} rows; the limit is 100,000.`, { limit: "100,000 rows" });
  }
  const wide = dataset.tables.find((t) => t.columns.length > LIMITS.columns);
  if (wide) {
    throw new TooLargeError(`Table "${wide.origin}" has ${wide.columns.length} columns; the limit is 500.`, {
      limit: "500 columns",
    });
  }
}
