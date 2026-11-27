import type { Cell } from "@/engine/dataset/types";
import { sum } from "@/engine/stats/basic";
import { findColumn } from "@/engine/tools/table";
import type { PackContext } from "./types";

/** Small, exact building blocks for pack metrics. Every metric formula is written with these. */

export const DAY_MS = 86_400_000;

export function values(c: PackContext, role: string): Cell[] {
  const id = c.map[role];
  return id ? findColumn(c.table, id).values : [];
}

export const isNumber = (v: Cell): v is number => typeof v === "number" && Number.isFinite(v);

export const total = (c: PackContext, role: string) => sum(values(c, role).filter(isNumber));

export const distinct = (c: PackContext, role: string) =>
  new Set(values(c, role).filter((v) => v !== null)).size;

/** Row indices where `test` holds for the role's value. */
export function rowsWhere(c: PackContext, role: string, test: (v: Cell) => boolean): number[] {
  return values(c, role).flatMap((v, r) => (test(v) ? [r] : []));
}

export const sumAt = (c: PackContext, role: string, rows: readonly number[]) => {
  const vs = values(c, role);
  return sum(rows.map((r) => vs[r] ?? null).filter(isNumber));
};

export const toTime = (v: Cell) =>
  typeof v === "string" ? Date.parse(`${v.slice(0, 10)}T00:00:00Z`) : Number.NaN;

/** Whole days from `from` to `to` for each row (optionally only `rows`) where both are dates. */
export function daysBetween(c: PackContext, from: string, to: string, rows?: ReadonlySet<number>): number[] {
  const a = values(c, from);
  const b = values(c, to);
  return a.flatMap((v, r) => {
    if (rows && !rows.has(r)) return [];
    const d = (toTime(b[r] ?? null) - toTime(v)) / DAY_MS;
    return Number.isFinite(d) ? [d] : [];
  });
}

export const ratio = (part: number, whole: number) => (whole === 0 ? null : part / whole);
export const percent = (part: number, whole: number) => (whole === 0 ? null : (part / whole) * 100);
export const average = (xs: readonly number[]) => (xs.length === 0 ? null : sum(xs) / xs.length);

/** Totals of one role per distinct value of another (e.g. spend by vendor). */
export function totalsBy(c: PackContext, groupRole: string, amountRole: string): Record<string, number> {
  const groups = values(c, groupRole);
  const amounts = values(c, amountRole);
  const out: Record<string, number> = {};
  groups.forEach((g, r) => {
    const a = amounts[r] ?? null;
    if (g !== null && isNumber(a)) out[String(g)] = (out[String(g)] ?? 0) + a;
  });
  return out;
}

export const truthy = (v: Cell) =>
  v === true || (typeof v === "string" && /^(y|yes|true|approved|billable)$/i.test(v.trim()));
