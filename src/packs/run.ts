import { MissingColumnsError } from "@/lib/errors";
import type { Dataset } from "@/engine/dataset/types";
import { runTool } from "@/engine/tools/registry";
import { findTable } from "@/engine/tools/table";
import type { ToolName, ToolOutput } from "@/engine/tools/types";
import { mapRoles, missingRoles, withReadings } from "./roles";
import type { MetricValue, Pack, PackContext } from "./types";

/**
 * Runs one pack over one table: maps roles, then runs every check and metric whose roles are present.
 * Checks that cannot run are listed, never silently dropped.
 */
export interface CheckResult {
  title: string;
  tool: ToolName;
  args: Record<string, unknown>;
  output: ToolOutput;
}

export interface MetricResult {
  id: string;
  label: string;
  formula: string;
  value: MetricValue;
}

export interface PackRun {
  pack: Pack["id"];
  table: string;
  map: PackContext["map"];
  checks: CheckResult[];
  metrics: MetricResult[];
  notRun: { title: string; missing: string[] }[];
}

const missingFor = (needs: readonly string[], c: PackContext) => needs.filter((n) => !c.map[n]);

/**
 * Runs whatever the table allows (spec §5.3 Roles, AC-27): a pack the AI chose is never refused. A check whose
 * columns are absent is listed as not run. A metric is also listed when a required column is absent, because
 * metric formulas rely on the pack's required columns without naming them.
 */
export function runPackAvailable(pack: Pack, dataset: Dataset, tableId: string, asOf: string): PackRun {
  return runPackWith(pack, dataset, { tableId, asOf });
}

export interface PackRunOptions {
  tableId: string;
  asOf: string;
  /** Role id → column id from System 1's typed readings; each still meets the role's type (`withReadings`). */
  readings?: Readonly<Record<string, string>>;
}

/** `runPackAvailable` with System 1's pack-role readings applied over the header rules. */
export function runPackWith(pack: Pack, dataset: Dataset, options: PackRunOptions): PackRun {
  const { tableId, asOf } = options;
  const table = findTable(dataset, tableId);
  const headers = mapRoles(pack.roles, table);
  const map = options.readings ? withReadings(pack.roles, table, headers, options.readings) : headers;
  const c: PackContext = { dataset, table, map, asOf };
  const required = pack.roles.filter((r) => r.required).map((r) => r.id);
  const notRun: PackRun["notRun"] = [];
  const checks = pack.checks.flatMap((check) => {
    const gaps = missingFor(check.needs, c);
    if (gaps.length > 0) return (notRun.push({ title: check.title, missing: gaps }), []);
    const args = check.args(c);
    return [{ title: check.title, tool: check.tool, args, output: runTool(dataset, check.tool, args) }];
  });
  const metrics = pack.metrics.flatMap((m) => {
    const gaps = missingFor([...new Set([...m.needs, ...required])], c);
    if (gaps.length > 0) return (notRun.push({ title: m.label, missing: gaps }), []);
    return [{ id: m.id, label: m.label, formula: m.formula, value: m.compute(c) }];
  });
  return { pack: pack.id, table: tableId, map, checks, metrics, notRun };
}

/** The strict run, for a pack the user picks by hand: refused when a required column is missing (AC-21). */
export function runPack(pack: Pack, dataset: Dataset, tableId: string, asOf: string): PackRun {
  const table = findTable(dataset, tableId);
  const missing = missingRoles(pack, mapRoles(pack.roles, table));
  if (missing.length > 0) throw new MissingColumnsError(missing);
  return runPackAvailable(pack, dataset, tableId, asOf);
}
