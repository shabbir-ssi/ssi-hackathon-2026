import type { Dataset } from "@/engine/dataset/types";
import { runTool } from "@/engine/tools/registry";
import { findTable } from "@/engine/tools/table";
import type { ToolName, ToolOutput } from "@/engine/tools/types";
import { mapRoles, withReadings } from "./roles";
import type { MetricValue, Pack, PackContext } from "./types";

/**
 * Runs one pack over one table: maps roles, then runs every check and metric whose own inputs are present.
 * There are no column requirements (owner, 2026-11-29): nothing is refused for an absent column. A check or
 * metric that cannot run is listed with the columns it needs, never silently dropped.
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
  /** `reason` is set when the inputs were there but the computation could not finish on this data. */
  notRun: { title: string; missing: string[]; reason?: string }[];
}

const missingFor = (needs: readonly string[], c: PackContext) => needs.filter((n) => !c.map[n]);

/** Odd data (one row, all text, unicode headers) must never stop a run: a failure is listed as not run. */
function attempt<T>(title: string, notRun: PackRun["notRun"], work: () => T): T[] {
  try {
    return [work()];
  } catch (error) {
    const why = error instanceof Error ? error.message.slice(0, 160) : "it failed on this data";
    notRun.push({ title, missing: [], reason: `could not be computed: ${why}` });
    return [];
  }
}

/** Runs whatever the table allows (spec §5.3 Roles, AC-27), on the header rules alone. */
export function runPackAvailable(pack: Pack, dataset: Dataset, tableId: string, asOf: string): PackRun {
  return runPackWith(pack, dataset, { tableId, asOf });
}

export interface PackRunOptions {
  tableId: string;
  asOf: string;
  /**
   * Role id → column id from the AI analyst's and System 1's readings; each still meets the role's type
   * (`withReadings`) and wins over the header rules.
   */
  readings?: Readonly<Record<string, string>>;
}

/**
 * `runPackAvailable` with the readings applied over the header rules. Each check and metric runs when the
 * roles it names (`needs`) are mapped; otherwise it is listed as not run with those roles.
 */
export function runPackWith(pack: Pack, dataset: Dataset, options: PackRunOptions): PackRun {
  const { tableId, asOf } = options;
  const table = findTable(dataset, tableId);
  const headers = mapRoles(pack.roles, table);
  const map = options.readings ? withReadings(pack.roles, table, headers, options.readings) : headers;
  const c: PackContext = { dataset, table, map, asOf };
  const notRun: PackRun["notRun"] = [];
  const checks = pack.checks.flatMap((check) => {
    const gaps = missingFor(check.needs, c);
    if (gaps.length > 0) return (notRun.push({ title: check.title, missing: gaps }), []);
    return attempt(check.title, notRun, () => {
      const args = check.args(c);
      return { title: check.title, tool: check.tool, args, output: runTool(dataset, check.tool, args) };
    });
  });
  const metrics = pack.metrics.flatMap((m) => {
    const gaps = missingFor(m.needs, c);
    if (gaps.length > 0) return (notRun.push({ title: m.label, missing: gaps }), []);
    return attempt(m.label, notRun, () => ({
      id: m.id,
      label: m.label,
      formula: m.formula,
      value: m.compute(c),
    }));
  });
  return { pack: pack.id, table: tableId, map, checks, metrics, notRun };
}
