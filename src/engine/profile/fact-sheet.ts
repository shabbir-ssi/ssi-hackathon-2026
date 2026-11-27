import { stableHash } from "@/lib/ids";
import type { Dataset, Table } from "../dataset/types";
import { profileColumn, type ColumnProfile } from "./column";

/**
 * The fact sheet: everything the profiler measured, as plain data. It never reads the clock, so the same
 * file always yields the same hash (AC-19); record age is computed against a date the caller passes.
 */
export interface TableProfile {
  table: string;
  origin: string;
  rows: number;
  /** Rows identical to an earlier row (every column equal). */
  duplicateRows: number;
  /** Latest date across the table's date columns: the input to the currency dimension. */
  latestRecord: string | null;
  columns: ColumnProfile[];
}

export interface FactSheet {
  dataset: string;
  format: Dataset["format"];
  tables: TableProfile[];
  /** Accuracy needs a reference source, so it is stated as a limit rather than measured. */
  limits: string[];
  hash: string;
}

const ACCURACY_LIMIT = "Accuracy is not measured: it needs a trusted reference source to compare against.";

/** Rows identical to an earlier row (every column equal), by index. */
export function duplicateRowIndices(table: Table): number[] {
  const seen = new Set<string>();
  const duplicates: number[] = [];
  for (let r = 0; r < table.rows; r += 1) {
    const key = JSON.stringify(table.values.map((column) => column[r] ?? null));
    if (seen.has(key)) duplicates.push(r);
    else seen.add(key);
  }
  return duplicates;
}

function latestRecord(columns: readonly ColumnProfile[]): string | null {
  const latest = columns.flatMap((c) => c.dates?.max ?? []).sort();
  return latest.at(-1) ?? null;
}

export function profileTable(table: Table): TableProfile {
  const columns = table.columns.map((_, c) => profileColumn(table, c));
  return {
    table: table.id,
    origin: table.origin,
    rows: table.rows,
    duplicateRows: duplicateRowIndices(table).length,
    latestRecord: latestRecord(columns),
    columns,
  };
}

export async function buildFactSheet(dataset: Dataset): Promise<FactSheet> {
  const body = {
    dataset: dataset.sha256,
    format: dataset.format,
    tables: dataset.tables.map(profileTable),
    limits: [ACCURACY_LIMIT],
  };
  return { ...body, hash: await stableHash(body) };
}

/** Currency: whole days between the latest record and `asOf` (both ISO dates). */
export function recordAgeDays(latest: string | null, asOf: string): number | null {
  if (!latest) return null;
  return Math.floor(
    (Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`) - Date.parse(`${latest}T00:00:00Z`)) / 86_400_000,
  );
}
