import { z } from "zod";
import type { Cell, Table } from "../dataset/types";
import {
  column,
  columnArg,
  columnHit,
  findColumn,
  findTable,
  hitAt,
  tableArg,
  type ColumnRef,
} from "./table";
import { notApplicable, output, type Tool } from "./types";
import { shapeOf } from "./views";

/**
 * Structure tools (spec §5.9.8), run on every file: columns that say nothing, placeholders standing in for
 * "missing", one record entered under two ids, numbers missing from an integer key, and no date column.
 */

export const constantColumn: Tool<z.infer<typeof columnArg>> = {
  name: "constant_column",
  family: "integrity",
  rule: "a column with one distinct non-empty value (needs at least 2 rows)",
  args: columnArg,
  run(dataset, args) {
    const ref = column(dataset, args);
    if (ref.table.rows < 2) return notApplicable("fewer than 2 rows");
    const shape = shapeOf(ref.values);
    if (shape.present === 0) return notApplicable("the column is empty");
    const hits =
      shape.distinct === 1 ? [columnHit(ref, `every filled row holds "${String(shape.top)}"`)] : [];
    return output(hits, { distinct: shape.distinct, topShare: shape.topCount / shape.present });
  },
};

const PLACEHOLDERS = new Set(["n/a", "na", "null", "none", "-", "--", "?", "unknown", "tbd"]);
const SENTINEL_DATES = new Set(["1900-01-01", "9999-12-31"]);

function isPlaceholder(value: Cell): boolean {
  if (typeof value !== "string") return false;
  const text = value.trim().toLowerCase();
  return PLACEHOLDERS.has(text) || SENTINEL_DATES.has(text.slice(0, 10));
}

export const hiddenNulls: Tool<z.infer<typeof columnArg>> = {
  name: "hidden_nulls",
  family: "integrity",
  rule: 'placeholders standing in for "missing": N/A, NA, null, none, -, --, ?, unknown, TBD, 1900-01-01, 9999-12-31',
  args: columnArg,
  run(dataset, args) {
    const ref = column(dataset, args);
    const hits = ref.values.flatMap((v, r) =>
      isPlaceholder(v) ? [hitAt(ref, r, `"${String(v)}" stands in for a missing value`)] : [],
    );
    return output(hits);
  },
};

const MIN_OTHER_COLUMNS = 3;
const duplicateArgs = tableArg.extend({ keys: z.array(z.string().min(1)).min(1).max(5) });

/** [row, earlier row] for every row equal to an earlier one outside the keys but with a different key. */
function twins(t: Table, keys: ColumnRef[]): [number, number][] {
  const keyIndex = new Set(keys.map((k) => k.index));
  const rest = t.values.filter((_, c) => !keyIndex.has(c));
  const keyOf = (r: number) => JSON.stringify(keys.map((k) => k.values[r] ?? null));
  const first = new Map<string, number>();
  const found: [number, number][] = [];
  for (let r = 0; r < t.rows; r += 1) {
    const cells = rest.map((values) => values[r] ?? null);
    if (cells.every((v) => v === null)) continue;
    const signature = JSON.stringify(cells);
    const earlier = first.get(signature);
    if (earlier === undefined) first.set(signature, r);
    else if (keyOf(earlier) !== keyOf(r)) found.push([r, earlier]);
  }
  return found;
}

export const duplicateIgnoringId: Tool<z.infer<typeof duplicateArgs>> = {
  name: "duplicate_ignoring_id",
  family: "integrity",
  rule: "rows identical in every column except the key columns (needs a key and at least 3 other columns)",
  args: duplicateArgs,
  run(dataset, { table, keys }) {
    const t = findTable(dataset, table);
    const refs = keys.map((k) => findColumn(t, k));
    const key = findColumn(t, keys[0] ?? "");
    if (t.columns.length - new Set(refs.map((k) => k.index)).size < MIN_OTHER_COLUMNS)
      return notApplicable("fewer than 3 columns besides the key");
    const hits = twins(t, refs).map(([row, earlier]) =>
      hitAt(key, row, `same record as row ${earlier + 1} under a different ${key.column.header}`),
    );
    return output(hits, { rows: t.rows });
  },
};

export const idGaps: Tool<z.infer<typeof columnArg>> = {
  name: "id_gaps",
  family: "integrity",
  rule: "numbers missing from an integer key: (max − min + 1) − distinct values",
  args: columnArg,
  run(dataset, args) {
    const ref = column(dataset, args);
    const present = ref.values.filter((v) => v !== null);
    if (present.length === 0 || !present.every((v) => typeof v === "number" && Number.isInteger(v)))
      return notApplicable("the key is not an integer");
    const ids = [...new Set(present as number[])].sort((a, b) => a - b);
    const min = ids[0] ?? 0;
    const max = ids.at(-1) ?? 0;
    const missing = max - min + 1 - ids.length;
    const hits =
      missing > 0 ? [columnHit(ref, `${missing} number(s) missing between ${min} and ${max}`)] : [];
    return output(hits, { missing, min, max, distinct: ids.length });
  },
};

export const timeAxis: Tool<z.infer<typeof tableArg>> = {
  name: "time_axis",
  family: "integrity",
  rule: "no column of type date: the file is one snapshot, so no trend and no before-and-after comparison",
  args: tableArg,
  run(dataset, { table }) {
    const t = findTable(dataset, table);
    const dates = t.columns.filter((c) => c.physical === "date").length;
    const hits =
      dates === 0
        ? [{ table, where: table, detail: "no date column: one snapshot, so no trend can be measured" }]
        : [];
    return output(hits, { dateColumns: dates });
  },
};
