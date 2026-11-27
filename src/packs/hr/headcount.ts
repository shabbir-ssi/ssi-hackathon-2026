import { buildTable } from "@/engine/dataset/build-table";
import type { Cell, Table } from "@/engine/dataset/types";
import { toTime, values } from "../measures";
import type { PackContext } from "../types";

/**
 * HR headcount from an employee list (spec §5.9.4 "entity list → derived monthly headcount snapshot").
 * Someone counts on a date when hired on or before it and not yet gone (termination after it, or none).
 */

export function activeOn(c: PackContext, date: string): number[] {
  const at = toTime(date);
  const hired = values(c, "hire_date");
  const left = values(c, "termination_date");
  return hired.flatMap((h, r) => {
    const end = toTime(left[r] ?? null);
    return toTime(h) <= at && (!Number.isFinite(end) || end > at) ? [r] : [];
  });
}

/** The last day of each of the `count` months ending with `asOf`'s month; a month-end after `asOf` becomes `asOf`. */
export function monthEnds(asOf: string, count = 12): string[] {
  const [y = 0, m = 1] = asOf.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const end = new Date(Date.UTC(y, m - count + i + 1, 0)).toISOString().slice(0, 10);
    return end > asOf ? asOf : end;
  });
}

/** One row per month-end (and department when mapped): a periodic snapshot whose headcount is semi-additive. */
export function headcountSnapshot(c: PackContext, months = 12): Table {
  const departments = values(c, "department");
  const rows: Cell[][] = monthEnds(c.asOf, months).flatMap((date) => {
    const active = activeOn(c, date);
    if (!c.map.department) return [[date, "All", active.length]];
    const counts = new Map<string, number>();
    for (const r of active)
      counts.set(
        String(departments[r] ?? "(blank)"),
        (counts.get(String(departments[r] ?? "(blank)")) ?? 0) + 1,
      );
    return [...counts].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([dept, n]) => [date, dept, n]);
  });
  return buildTable({
    id: `${c.table.id}_headcount`,
    origin: `derived from ${c.table.id}`,
    headers: ["month", "department", "headcount"],
    rows,
    locator: { kind: "path", base: `derived.${c.table.id}_headcount` },
  });
}
