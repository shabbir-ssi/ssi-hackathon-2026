import { z } from "zod";
import { parseDate } from "../dataset/infer";
import { ID_NAME } from "../dataset/names";
import type { Cell } from "../dataset/types";
import { scanDataset } from "../safety/injection";
import {
  column,
  columnArg,
  columnsOf,
  findColumn,
  findTable,
  hitAt,
  normalise,
  tableArg,
  type ColumnRef,
} from "../tools/table";
import { output, type Hit, type Tool } from "../tools/types";

/** Integrity detectors (spec §5.9.2): keys, references, cycles, spelling variants, mangled IDs, injection. */

const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)";
const EXCEL_DATE = new RegExp(`^(\\d{1,2}-${MONTH}(-\\d{2,4})?|${MONTH}-\\d{2,4})$`, "i");
const dateLike = (v: Cell) => parseDate(v) !== null || (typeof v === "string" && EXCEL_DATE.test(v.trim()));

export const idMangledToDate: Tool<z.infer<typeof tableArg>> = {
  name: "id_mangled_to_date",
  family: "integrity",
  rule: "an ID or code column holding values that were converted to dates (e.g. 1-Mar, 2026-03-01)",
  args: tableArg,
  run(dataset, { table }) {
    const ids = columnsOf(findTable(dataset, table)).filter((c) => ID_NAME.test(c.column.id));
    const hits = ids.flatMap((ref) =>
      ref.values.flatMap((v, r) => (dateLike(v) ? [hitAt(ref, r, `ID value ${v} looks like a date`)] : [])),
    );
    return output(hits, { idColumns: ids.length });
  },
};

const keyArgs = tableArg.extend({
  columns: z.array(z.string().min(1)).min(1).max(5),
  normalise: z.boolean().optional(),
  within: z.strictObject({ column: z.string().min(1), days: z.int().min(1).max(366) }).optional(),
});

const days = (a: Cell, b: Cell) =>
  Math.abs(Date.parse(`${String(a)}T00:00:00Z`) - Date.parse(`${String(b)}T00:00:00Z`)) / 86_400_000;

export const keyUniqueness: Tool<z.infer<typeof keyArgs>> = {
  name: "key_uniqueness",
  family: "integrity",
  rule: "a key (one or more columns, optionally normalised and within N days) that repeats",
  args: keyArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const refs = args.columns.map((c) => findColumn(t, c));
    const date = args.within ? findColumn(t, args.within.column) : null;
    const key = (r: number) =>
      JSON.stringify(
        refs.map((ref) => (args.normalise ? normalise(ref.values[r] ?? null) : (ref.values[r] ?? null))),
      );
    const seen = new Map<string, number[]>();
    const hits: Hit[] = [];
    for (let r = 0; r < t.rows; r += 1) {
      if (refs.every((ref) => ref.values[r] === null)) continue;
      const earlier = seen.get(key(r)) ?? [];
      const match = earlier.find(
        (e) =>
          !date || !args.within || days(date.values[e] ?? null, date.values[r] ?? null) <= args.within.days,
      );
      if (match !== undefined)
        hits.push(
          hitAt(refs[0] ?? findColumn(t, args.columns[0] ?? ""), r, `repeats the key of row ${match + 1}`),
        );
      seen.set(key(r), [...earlier, r]);
    }
    return output(hits, { rows: t.rows });
  },
};

const fkArgs = columnArg.extend({ refTable: z.string().min(1), refColumn: z.string().min(1) });

export const foreignKey: Tool<z.infer<typeof fkArgs>> = {
  name: "foreign_key",
  family: "integrity",
  rule: "a reference to a row that does not exist in the referenced table",
  args: fkArgs,
  run(dataset, args) {
    const ref = column(dataset, args);
    const target = column(dataset, { table: args.refTable, column: args.refColumn });
    const known = new Set(target.values.filter((v) => v !== null).map(String));
    const hits = ref.values.flatMap((v, r) =>
      v !== null && !known.has(String(v))
        ? [hitAt(ref, r, `${v} not found in ${args.refTable}.${args.refColumn}`)]
        : [],
    );
    return output(hits);
  },
};

const cycleArgs = tableArg.extend({ id: z.string().min(1), parent: z.string().min(1) });

function cycleMembers(ids: ColumnRef, parents: ColumnRef): number[] {
  const rowOf = new Map(ids.values.map((v, r) => [String(v), r]));
  const inCycle = new Set<number>();
  for (let start = 0; start < ids.values.length; start += 1) {
    const path: number[] = [];
    let r: number | undefined = start;
    while (r !== undefined && !path.includes(r) && path.length <= ids.values.length) {
      path.push(r);
      const parent: Cell = parents.values[r] ?? null;
      r = parent === null ? undefined : rowOf.get(String(parent));
    }
    if (r !== undefined && path.includes(r))
      for (const member of path.slice(path.indexOf(r))) inCycle.add(member);
  }
  return [...inCycle].sort((a, b) => a - b);
}

export const cycleDetection: Tool<z.infer<typeof cycleArgs>> = {
  name: "cycle_detection",
  family: "integrity",
  rule: "a self-reference that loops (e.g. A reports to B, B reports to A)",
  args: cycleArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const ids = findColumn(t, args.id);
    const members = cycleMembers(ids, findColumn(t, args.parent));
    return output(members.map((r) => hitAt(ids, r, "part of a reporting loop")));
  },
};

const variantArgs = columnArg.extend({ entity: z.boolean().optional() });
const LEGAL = /\b(inc|incorporated|ltd|limited|llc|plc|corp|corporation|co|company|gmbh)\b/g;

export const categoryVariants: Tool<z.infer<typeof variantArgs>> = {
  name: "category_variants",
  family: "integrity",
  rule: "one category spelt several ways (case, spacing, punctuation; legal suffixes for entity names)",
  args: variantArgs,
  run(dataset, args) {
    const ref = column(dataset, args);
    // Normalising is the costly step; a column has far fewer spellings than rows, so each is done once.
    const known = new Map<Cell, string>();
    const canon = (v: Cell) => {
      const cached = known.get(v);
      if (cached !== undefined) return cached;
      const n = normalise(v);
      const result = args.entity ? n.replace(LEGAL, "").replace(/\s+/g, " ").trim() : n;
      known.set(v, result);
      return result;
    };
    const spellings = new Map<string, Map<string, number>>();
    for (const v of ref.values) {
      if (v === null) continue;
      const group = spellings.get(canon(v)) ?? new Map<string, number>();
      group.set(String(v), (group.get(String(v)) ?? 0) + 1);
      spellings.set(canon(v), group);
    }
    const preferred = new Map(
      [...spellings].map(([k, g]) => [
        k,
        [...g].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0],
      ]),
    );
    const hits = ref.values.flatMap((v, r) => {
      const main = v === null ? undefined : preferred.get(canon(v));
      return main !== undefined && String(v) !== main
        ? [hitAt(ref, r, `"${v}" is a variant of "${main}"`)]
        : [];
    });
    return output(hits, { categories: spellings.size });
  },
};

const injectionArgs = z.strictObject({ table: z.string().min(1).optional() });

export const injectionScan: Tool<z.infer<typeof injectionArgs>> = {
  name: "injection_scan",
  family: "integrity",
  rule: "cells containing instruction-like text aimed at an AI (reported as Security, never followed)",
  args: injectionArgs,
  run(dataset, { table }) {
    const hits = scanDataset(dataset)
      .filter((h) => !table || h.table === table)
      .map((h) => ({
        table: h.table,
        where: h.where,
        row: h.row,
        detail: "instruction-like text in a cell",
      }));
    return output(hits);
  },
};
