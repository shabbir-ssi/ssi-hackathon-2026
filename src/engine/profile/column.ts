import { isEmpty, parseDate } from "../dataset/infer";
import type { Cell, Column, PhysicalType, SemanticType, Table } from "../dataset/types";
import { mean, median, numbers, sd, sum } from "../stats/basic";

/** Per-column quality dimensions (spec §5.9.1) and descriptive statistics. Pure; no model input here. */

export interface TopValue {
  value: Cell;
  count: number;
}

export interface NumericSummary {
  min: number;
  max: number;
  sum: number;
  mean: number;
  median: number;
  sd: number;
}

export interface ColumnProfile {
  table: string;
  column: string;
  header: string;
  physical: PhysicalType;
  semantic?: SemanticType;
  masked: boolean;
  special: boolean;
  rows: number;
  present: number;
  /** Non-empty ÷ rows. */
  completeness: number;
  /** Share of non-empty values that parse as the column's physical type. */
  validity: number;
  distinct: number;
  /** Every row present and unique: a candidate key. */
  isKey: boolean;
  top: TopValue[];
  numeric?: NumericSummary;
  dates?: { min: string; max: string };
}

const TOP_N = 5;

/** Whether a non-empty value parses as the column's physical type (the validity dimension). */
export const VALID: Record<PhysicalType, (v: Cell) => boolean> = {
  number: (v) => typeof v === "number",
  boolean: (v) => typeof v === "boolean",
  date: (v) => parseDate(v) !== null,
  string: () => true,
  empty: () => true,
};

const share = (part: number, whole: number) => (whole === 0 ? 1 : part / whole);

/** Most frequent values, ties broken by first appearance so the order is deterministic. */
export function topValues(values: readonly Cell[], n = TOP_N): TopValue[] {
  const counts = new Map<Cell, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
}

function numericSummary(present: readonly Cell[]): NumericSummary | undefined {
  const xs = numbers(present);
  if (xs.length === 0) return undefined;
  return {
    min: Math.min(...xs),
    max: Math.max(...xs),
    sum: sum(xs),
    mean: mean(xs),
    median: median(xs),
    sd: xs.length > 1 ? sd(xs) : 0,
  };
}

function dateRange(present: readonly Cell[]): { min: string; max: string } | undefined {
  const dates = present.flatMap((v) => parseDate(v) ?? []).sort();
  const [first] = dates;
  const last = dates.at(-1);
  return first && last ? { min: first, max: last } : undefined;
}

function typedSummaries(column: Column, present: readonly Cell[]): Pick<ColumnProfile, "numeric" | "dates"> {
  if (column.physical === "number") return { numeric: numericSummary(present) };
  if (column.physical === "date") return { dates: dateRange(present) };
  return {};
}

export function profileColumn(table: Table, index: number): ColumnProfile {
  const column = table.columns[index];
  if (!column) throw new RangeError(`column ${index} not in table ${table.id}`);
  const present = (table.values[index] ?? []).filter((v) => !isEmpty(v));
  const distinct = new Set(present).size;
  return {
    table: table.id,
    column: column.id,
    header: column.header,
    physical: column.physical,
    ...(column.semantic ? { semantic: column.semantic } : {}),
    masked: column.masked === true,
    special: column.specialCategory === true,
    rows: table.rows,
    present: present.length,
    completeness: share(present.length, table.rows),
    validity: share(present.filter(VALID[column.physical]).length, present.length),
    distinct,
    isKey: table.rows > 1 && present.length === table.rows && distinct === table.rows,
    top: column.physical === "number" ? [] : topValues(present),
    ...typedSummaries(column, present),
  };
}
