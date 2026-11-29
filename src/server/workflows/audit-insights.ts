import "server-only";
import { buildFactBook } from "@/engine/facts/book";
import type { Fact } from "@/engine/facts/types";
import { getPack, runPackWith, type PackRun } from "@/packs";
import { confirmedRoles, readRoles } from "@/packs/role-readings";
import type { AnalystReading, PackBrief } from "../agents/ai-analyst";
import type { Prepared } from "./audit-prepare";
import { roleClaims } from "./audit-system1";

/**
 * The analyst's fact book and its pack-role readings (owner, 2026-11-29). The fact book is built by code in
 * stage 3, before the one analyst call, from what is known then: the file, the first pick's pack metrics and
 * System 1's confirmed outcome. The analyst's pack roles then decide which columns the verdict's pack runs on.
 */
export function factBookFor(ctx: Prepared, run: PackRun): Fact[] {
  const confirmed = confirmedRoles(ctx.table, readRoles(ctx.table, roleClaims(ctx.system1.judgements)));
  const measure = run.map.amount ?? run.map.debit ?? run.map.hourly_pay;
  const date = run.map.order_date ?? run.map.date ?? run.map.hire_date;
  return buildFactBook({
    table: ctx.table,
    metrics: run.metrics,
    hidden: ctx.system1.withheld,
    privacy: run.pack === "hr",
    ...(confirmed.outcome
      ? {
          outcome: {
            column: confirmed.outcome,
            ...(confirmed.positive === undefined ? {} : { positive: confirmed.positive }),
          },
        }
      : {}),
    ...(measure ? { measure } : {}),
    ...(date ? { date } : {}),
  });
}

/** Every pack with the roles its checks and metrics read, for the analyst's packRoles. */
export function packBriefs(packs: Iterable<ReturnType<typeof getPack>>): PackBrief[] {
  return [...packs].map((p) => ({
    id: p.id,
    label: p.label,
    rowType: p.rowType,
    roles: p.roles.map((r) => ({
      id: r.id,
      label: r.label,
      ...(r.type ? { type: Array.isArray(r.type) ? r.type.join(" or ") : r.type } : {}),
    })),
  }));
}

/** One of the analyst's pack-role readings as shown: whether the run used it (it fits the role's type). */
export interface PackRoleReading {
  role: string;
  label: string;
  column: string;
  used: boolean;
}

/**
 * The verdict's pack run with the analyst's pack roles applied over System 1's and the header rules: a column
 * the analyst names wins. A reading for a role the pack lacks, a missing column or the wrong type is not used.
 */
export function withAnalystRoles(
  ctx: Prepared,
  run: PackRun,
  readings: AnalystReading["packRoles"],
  asOf: string,
): { run: PackRun; packRoles: PackRoleReading[] } {
  const pack = getPack(run.pack);
  const known = readings.filter((r) => pack.roles.some((role) => role.id === r.role));
  if (known.length === 0) return { run, packRoles: shown(pack, readings, run) };
  const taken = new Set(known.map((r) => r.column));
  const base = Object.entries(run.map).filter(([, column]) => !taken.has(column));
  const map = { ...Object.fromEntries(base), ...Object.fromEntries(known.map((r) => [r.role, r.column])) };
  const next = runPackWith(pack, ctx.dataset, { tableId: ctx.table.id, asOf, readings: map });
  return { run: next, packRoles: shown(pack, readings, next) };
}

function shown(
  pack: ReturnType<typeof getPack>,
  readings: AnalystReading["packRoles"],
  run: PackRun,
): PackRoleReading[] {
  return readings.map((r) => ({
    role: r.role,
    label: pack.roles.find((role) => role.id === r.role)?.label ?? r.role,
    column: r.column,
    used: run.map[r.role] === r.column,
  }));
}
