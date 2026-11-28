import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CubeDefinition } from "@/engine/cube/definition";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import type { ToolName } from "@/engine/tools/types";
import type { PackId } from "@/packs";
import { createCaller } from "@/server/ai/provider";
import { RunBudget } from "@/server/budget/run-budget";
import { auditPipeline } from "@/server/workflows/audit";
import type { AuditDeps } from "@/server/workflows/audit-prepare";
import type { HrSnapshotExpected } from "../generators/hr-snapshot";
import { auditReplies, type AnalystScript, type AuditScript } from "./audit-replies";
import { recordedModels, type Responder } from "./recorded";

/**
 * The HR snapshot fixture audited end to end with recorded agents (spec §10.9, AC-44). The recorded analyst
 * says what a reader of that file would: the domain, the outcome and protected columns, the age rule from
 * `expected.json`, one claim code finds no support for, one no call can test, and a note on the unlabelled
 * score scales.
 */
const DIR = join(import.meta.dirname, "..", "fixtures", "domains", "hr-snapshot");

export const SNAPSHOT_CUBE: CubeDefinition = {
  table: "staff_snapshot",
  grain: "staff_id",
  factType: "entity",
  dimensions: [
    { name: "division", column: "division" },
    { name: "job_family", column: "job_family" },
  ],
  measures: [{ name: "pay", column: "monthly_pay", agg: "sum", additivity: "additive" }],
  metrics: [],
  groupingSets: [[], ["division"], ["job_family"]],
  privacy: { minGroupSize: 5 },
};

/** §10.9: the results code finds on its own, as findings per tool. Nothing else may carry a code tick. */
export const SNAPSHOT_TICKED: Partial<Record<ToolName, number>> = {
  conditional_constant: 1,
  noise_column: 3,
  constant_column: 3,
  threshold_dependency: 1,
  time_axis: 1,
  class_balance: 1,
  collinear_pair: 1,
  group_rates: 1,
  id_gaps: 1,
};

export async function loadSnapshot(): Promise<{ dataset: Dataset; expected: HrSnapshotExpected }> {
  const expected = JSON.parse(readFileSync(join(DIR, "expected.json"), "utf8")) as HrSnapshotExpected;
  const file = `${expected.table}.csv`;
  const dataset = await parseFile(new Uint8Array(readFileSync(join(DIR, file))), file);
  return { dataset, expected };
}

export function snapshotAnalyst(expected: HrSnapshotExpected): AnalystScript {
  const table = expected.table;
  return {
    reasons: ["staff_id, job_grade and left_firm describe employees at one point in time."],
    roles: [
      {
        role: "outcome",
        column: expected.outcome.column,
        reason: "It records whether the person left the firm.",
        positive: String(expected.outcome.positive),
        polarity: "adverse",
      },
      ...expected.protected.map((column) => ({
        role: "protected",
        column,
        reason: "A personal attribute that decisions should not depend on.",
      })),
      { role: "entity_id", column: "staff_id", reason: "It identifies one person per row." },
    ],
    findings: [
      {
        statement: "{{hits}} people look too young for the education level recorded for them.",
        call: { tool: "cross_field_rule", args: { table, rule: expected.results.implies.rule } },
      },
      {
        statement: "The division names may be spelt in more than one way.",
        call: { tool: "category_variants", args: { table, column: "division" } },
      },
      {
        statement: "The pay figures may have been recorded at different dates for different people.",
        call: null,
      },
    ],
    notes: [
      {
        text: "The score columns hold whole-number ratings whose levels are not labelled anywhere in the file.",
        about: "workplace_score",
      },
    ],
  };
}

export const snapshotScript = (
  expected: HrSnapshotExpected,
  over: Partial<AuditScript> = {},
): AuditScript => ({
  // The classifier's first pick is deliberately not HR: the analyst's verdict is the one that counts (AC-47).
  pack: "generic",
  verdict: "hr",
  cube: SNAPSHOT_CUBE,
  analyst: snapshotAnalyst(expected),
  ...over,
});

/** Runs the audit pipeline on recorded agents: no gateway, no database, $0. Events go to `emit`. */
export async function auditRecorded(
  dataset: Dataset,
  respond: Responder,
  options: { emit?: AuditDeps["emit"]; override?: PackId } = {},
) {
  const models = recordedModels(respond);
  const call = createCaller({ models, budget: new RunBudget(0.5) });
  const emit = options.emit ?? (async () => undefined);
  const out = await auditPipeline({ call, emit, asOf: "2026-11-28" }, dataset, options.override);
  return { ...out, turns: models.turns };
}

export const auditSnapshot = (dataset: Dataset, expected: HrSnapshotExpected) =>
  auditRecorded(dataset, auditReplies(snapshotScript(expected)));
