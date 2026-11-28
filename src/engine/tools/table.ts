import { z } from "zod";
import { NotFoundError } from "@/lib/errors";
import { locate } from "../dataset/locate";
import type { Cell, Column, Dataset, Table } from "../dataset/types";
import type { Hit } from "./types";

/** Shared lookups for tools: one way to find a table or column and to describe a row-level hit. */

export const tableArg = z.strictObject({ table: z.string().min(1) });
export const columnArg = tableArg.extend({ column: z.string().min(1) });
export type ColumnArg = z.infer<typeof columnArg>;

export function findTable(dataset: Dataset, id: string): Table {
  const table = dataset.tables.find((t) => t.id === id);
  if (!table) throw new NotFoundError(`table ${id}`);
  return table;
}

export interface ColumnRef {
  table: Table;
  index: number;
  column: Column;
  values: Cell[];
}

export function findColumn(table: Table, id: string): ColumnRef {
  const index = table.columns.findIndex((c) => c.id === id);
  const column = table.columns[index];
  if (!column) throw new NotFoundError(`column ${id} in ${table.id}`);
  return { table, index, column, values: table.values[index] ?? [] };
}

/** Every column of a table as a ColumnRef. */
export function columnsOf(table: Table): ColumnRef[] {
  return table.columns.map((column, index) => ({ table, index, column, values: table.values[index] ?? [] }));
}

export function column(dataset: Dataset, args: ColumnArg): ColumnRef {
  return findColumn(findTable(dataset, args.table), args.column);
}

export function hitAt(ref: ColumnRef, row: number, detail: string): Hit {
  return {
    table: ref.table.id,
    where: locate(ref.table, row, ref.index),
    row,
    column: ref.column.id,
    value: ref.values[row] ?? null,
    detail,
  };
}

/** A hit about a whole column rather than one cell. */
export function columnHit(ref: ColumnRef, detail: string): Hit {
  return {
    table: ref.table.id,
    where: `${ref.table.id}.${ref.column.header}`,
    column: ref.column.id,
    detail,
  };
}

export const pairArg = tableArg.extend({ a: z.string().min(1), b: z.string().min(1) });

/** A hit about two columns together. */
export function pairHit(a: ColumnRef, b: ColumnRef, detail: string): Hit {
  return { table: a.table.id, where: `${a.table.id}.${a.column.header} ~ ${b.column.header}`, detail };
}

/** Numeric cells with their row numbers (non-numbers skipped). */
export function numericRows(values: readonly Cell[]): { row: number; value: number }[] {
  return values.flatMap((v, row) => (typeof v === "number" && Number.isFinite(v) ? [{ row, value: v }] : []));
}

/** Lower-case, trimmed, punctuation-free, single-spaced: how two spellings of one value are compared. */
export function normalise(value: Cell): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
