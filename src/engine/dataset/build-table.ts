import { inferColumn } from "./infer";
import type { Cell, Column, Locator, Table } from "./types";

export interface TableInput {
  id: string;
  origin: string;
  headers: string[];
  /** Row-major raw values; short rows are padded with null. */
  rows: Cell[][];
  locator: Locator;
  parentTable?: string;
  parentRows?: number[];
}

function slug(header: string, index: number): string {
  const base = header
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return base || `column_${index + 1}`;
}

/** Unique, stable column ids; blank or repeated headers get a numbered id. */
function columnIds(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((header, i) => {
    const id = slug(header, i);
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    return n === 1 ? id : `${id}_${n}`;
  });
}

/** Builds a typed, columnar table from raw rows; the one place every parser turns rows into a Table. */
export function buildTable(input: TableInput): Table {
  const ids = columnIds(input.headers);
  const columns: Column[] = [];
  const values: Cell[][] = [];
  input.headers.forEach((header, c) => {
    const inferred = inferColumn(input.rows.map((row) => row[c] ?? null));
    columns.push({
      id: ids[c] ?? `column_${c + 1}`,
      header: header.trim() || `Column ${c + 1}`,
      physical: inferred.physical,
    });
    values.push(inferred.values);
  });
  return {
    id: input.id,
    origin: input.origin,
    rows: input.rows.length,
    columns,
    values,
    locator: input.locator,
    ...(input.parentTable ? { parentTable: input.parentTable, parentRows: input.parentRows ?? [] } : {}),
  };
}
