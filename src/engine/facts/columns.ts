import { ID_NAME, LEVEL_NAME, RATE_NAME } from "../dataset/names";
import type { Cell, Column, Table } from "../dataset/types";
import { mean, median, sum } from "../stats/basic";
import { numbersOf, shapeOf } from "../tools/views";
import type { Fact } from "./types";

/**
 * Which columns the fact book reads and the per-column facts. Masked, special-category and withheld columns
 * are never read; ids and codes are never summed.
 */
export interface Pick {
  column: Column;
  values: readonly Cell[];
  /** Placeholder-safe name, unique within the table. */
  slug: string;
}

export interface Columns {
  measures: Pick[];
  categories: Pick[];
  dates: Pick[];
}

export const MAX_MEASURES = 6;
export const MAX_CATEGORIES = 5;
const CATEGORY = { min: 2, max: 50 } as const;

export const round = (n: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

export const pct = (part: number, whole: number) => (whole === 0 ? null : round((part / whole) * 100, 1));

function slugOf(column: Column, index: number, used: Set<string>): string {
  const base =
    column.id
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "") || `col${index + 1}`;
  const slug = used.has(base) ? `${base}_${index + 1}` : base;
  used.add(slug);
  return slug;
}

const isMeasure = (p: Pick) =>
  p.column.physical === "number" && !ID_NAME.test(p.column.id) && shapeOf(p.values).distinct > 1;

/** A total of this column means something: not a rate, a level or a short scale (20 values or fewer). */
export const isAdditive = (p: Pick) =>
  !RATE_NAME.test(p.column.id) && !LEVEL_NAME.test(p.column.id) && shapeOf(p.values).distinct > 20;

function isCategory(p: Pick): boolean {
  if (p.column.physical !== "string" && p.column.physical !== "boolean") return false;
  const { distinct } = shapeOf(p.values);
  return distinct >= CATEGORY.min && distinct <= CATEGORY.max;
}

/** The table's readable columns, sorted into measures, categories and dates. */
export function pickColumns(table: Table, hidden: ReadonlySet<string> = new Set()): Columns {
  const used = new Set<string>();
  const picks = table.columns.flatMap((column, i): Pick[] => {
    const slug = slugOf(column, i, used);
    if (column.masked || column.specialCategory || hidden.has(column.id)) return [];
    return [{ column, values: table.values[i] ?? [], slug }];
  });
  return {
    measures: picks.filter(isMeasure).slice(0, MAX_MEASURES),
    categories: picks.filter(isCategory).slice(0, MAX_CATEGORIES),
    dates: picks.filter((p) => p.column.physical === "date" && shapeOf(p.values).present > 0),
  };
}

const fact = (key: string, label: string, value: number | string | null): Fact[] =>
  value === null || (typeof value === "number" && !Number.isFinite(value)) ? [] : [{ key, label, value }];

export function measureFacts(p: Pick): Fact[] {
  const xs = numbersOf(p.values);
  if (xs.length === 0) return [];
  const h = p.column.header;
  return [
    ...fact(`${p.slug}.total`, `sum of ${h}`, round(sum(xs))),
    ...fact(`${p.slug}.mean`, `average ${h}`, round(mean(xs))),
    ...fact(`${p.slug}.median`, `median ${h}`, round(median(xs))),
    ...fact(`${p.slug}.min`, `smallest ${h}`, round(Math.min(...xs))),
    ...fact(`${p.slug}.max`, `largest ${h}`, round(Math.max(...xs))),
  ];
}

/** A group may be named unless privacy applies and it has fewer than 5 rows. */
export const nameable = (rows: number, privacy: boolean) => !privacy || rows >= 5;

/** Shown group names are cut to 40 characters: they are file text, carried as data only. */
export const label = (v: Cell) => String(v).slice(0, 40);

export function categoryFacts(p: Pick, privacy: boolean): Fact[] {
  const shape = shapeOf(p.values);
  const h = p.column.header;
  const top = shape.top !== null && nameable(shape.topCount, privacy);
  return [
    ...fact(`${p.slug}.distinct`, `different values in ${h}`, shape.distinct),
    ...(top ? fact(`${p.slug}.top`, `most common ${h}`, label(shape.top)) : []),
    ...fact(
      `${p.slug}.top_share_pct`,
      `percent of filled rows holding the most common ${h}`,
      pct(shape.topCount, shape.present),
    ),
  ];
}

export function fileFacts(table: Table): Fact[] {
  const cells = table.rows * table.columns.length;
  const empty = table.values.reduce((n, values) => n + table.rows - shapeOf(values).present, 0);
  return [
    ...fact("file.rows", "rows in the file", table.rows),
    ...fact("file.columns", "columns in the file", table.columns.length),
    ...fact("file.empty_cells", "empty cells in the file", empty),
    ...fact("file.empty_pct", "percent of all cells that are empty", pct(empty, cells)),
  ];
}

export { fact };
