import "server-only";
import { buildCube, type CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import { designCube, type DesignAttempt } from "@/engine/cube/design-loop";
import { grainCandidates } from "@/engine/cube/grain";
import type { Dataset, Table } from "@/engine/dataset/types";
import { buildDataCard } from "@/engine/profile/card";
import { buildFactSheet, type FactSheet } from "@/engine/profile/fact-sheet";
import { getPack, runPackWith, type PackId, type PackRun } from "@/packs";
import { headcountSnapshot } from "@/packs/hr/headcount";
import type { Caller } from "../ai/provider";
import { ask } from "../agents/agent";
import { cubeArchitect } from "../agents/cube-architect";
import type { EventType } from "../db/queries/events";
import type { System1 } from "../system1/judge";
import { applyMeasures, readFile, withoutSamples, type FileReading, type StagedDeps } from "./audit-system1";
import { primaryTable, type FirstPick } from "./domain";

/** Audit stages 1–3 (spec §5.3): profile, System 1's first pick and column readings, then the cube. */
export interface AuditDeps {
  call: Caller;
  emit: (type: EventType, by: string, data?: Record<string, unknown>) => Promise<void>;
  asOf: string;
  /** The run's System 1 (Jev first). Pipelines given none answer typed questions with the typed judge alone. */
  s1?: System1;
}

export interface Prepared {
  dataset: Dataset;
  table: Table;
  sheet: FactSheet;
  card: string;
  /** System 1's stage 2 reading of the file. */
  system1: FileReading;
}

/**
 * Runs independent pieces of a stage side by side and waits for all of them, so a failure in one never
 * leaves another still writing events after the run has been marked failed. The first failure is rethrown.
 */
export async function together<T extends readonly unknown[]>(
  tasks: readonly [...{ [K in keyof T]: Promise<T[K]> }],
): Promise<T> {
  const settled = await Promise.allSettled(tasks);
  const failed = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
  if (failed) throw failed.reason;
  return settled.map((s) => (s.status === "fulfilled" ? s.value : undefined)) as unknown as T;
}

export interface Start {
  ctx: Prepared;
  first: FirstPick;
}

/**
 * Stages 1 and 2: profile, then System 1 reads the file (the first pick, then every column). What each column
 * measures feeds the data card; a column with possible instruction-like text has its samples withheld from
 * every later prompt. The first pick only starts the work: the audit never pauses on it (AC-27).
 */
export async function prepare(deps: StagedDeps, raw: Dataset): Promise<Start> {
  const rawTable = primaryTable(raw.tables);
  if (!rawTable) throw new Error("the dataset has no tables");
  const reading = await readFile(deps, await buildFactSheet(raw), rawTable);
  const typed = applyMeasures(raw, rawTable.id, reading.judgements);
  const sheet = await buildFactSheet(typed);
  const card = buildDataCard(withoutSamples(sheet, reading.withheld));
  const table = primaryTable(typed.tables) ?? rawTable;
  const domain = reading.judgements.find((j) => j.job === "domain");
  await deps.emit("domain.classified", "system1", {
    ...reading.first,
    firstPick: true,
    band: domain?.band ?? "hand_off",
    source: domain?.source ?? "claude",
  });
  await deps.emit("dataset.profiled", "profiler", {
    hash: sheet.hash,
    tables: typed.tables.length,
    cardTokens: card.tokens,
    withheld: card.withheld.length,
    samplesWithheld: reading.withheld.size,
  });
  return { ctx: { dataset: typed, table, sheet, card: card.text, system1: reading }, first: reading.first };
}

export interface CubeResult {
  status: "built" | "failed";
  definition?: CubeDefinition;
  cells: CubeCell[];
  attempts: DesignAttempt[];
  reason?: string;
  derived?: { definition: CubeDefinition; cells: CubeCell[] };
}

/** HR's derived monthly headcount snapshot: a fixed, code-defined cube (headcount is semi-additive). */
function hrHeadcountCube(run: PackRun, ctx: Prepared, asOf: string): CubeResult["derived"] {
  // Headcount is counted from hire dates; a snapshot file without one has no such cube.
  if (run.pack !== "hr" || !run.map.hire_date) return undefined;
  const table = headcountSnapshot({ dataset: ctx.dataset, table: ctx.table, map: run.map, asOf });
  const definition: CubeDefinition = {
    table: table.id,
    grain: "month, department",
    factType: "periodic_snapshot",
    dimensions: [
      { name: "month", column: "month" },
      { name: "department", column: "department" },
    ],
    measures: [
      {
        name: "headcount",
        column: "headcount",
        agg: "sum",
        additivity: "semi_additive",
        semiAdditiveRollup: "period_end",
      },
    ],
    metrics: [],
    groupingSets: [[], ["month"], ["department"]],
  };
  return { definition, cells: buildCube(definition, table) };
}

export async function designAndBuild(deps: AuditDeps, ctx: Prepared, run: PackRun): Promise<CubeResult> {
  const pack = getPack(run.pack);
  const grains = grainCandidates(ctx.table);
  const outcome = await designCube(async (feedback) => {
    const input = {
      card: ctx.card,
      table: ctx.table.id,
      pack: {
        id: pack.id,
        rowType: pack.rowType,
        roles: { ...run.map },
        metrics: pack.metrics.map((m) => m.id),
      },
      readings: ctx.system1.readings.map(({ column, measures, packRole }) => ({
        column,
        measures,
        packRole,
      })),
      grains,
      feedback,
    };
    // Haiku designs first; a rejected design is redone once by Sonnet with code's reasons (AC-17).
    return (await ask(deps.call, cubeArchitect, input, feedback.length > 0 ? "strong" : undefined)).output;
  }, ctx.table);
  const shape = outcome.ok
    ? { dimensions: outcome.definition.dimensions.length, measures: outcome.definition.measures.length }
    : {};
  for (const a of outcome.attempts) {
    const built = a.problems.length === 0;
    await deps.emit(built ? "cube.built" : "cube.rejected", "cube_builder", {
      attempt: a.attempt,
      problems: a.problems,
      ...(built ? shape : {}),
    });
  }
  const derived = hrHeadcountCube(run, ctx, deps.asOf);
  if (!outcome.ok)
    return { status: "failed", cells: [], attempts: outcome.attempts, reason: outcome.reason, derived };
  return {
    status: "built",
    definition: outcome.definition,
    cells: outcome.cells,
    attempts: outcome.attempts,
    derived,
  };
}

/**
 * The pack's checks and metrics on this table; whatever lacks its columns is listed as not run (AC-47). System
 * 1's pack-role readings, when asked about this pack, apply over the header rules.
 */
export function packRunFor(
  ctx: Prepared,
  pack: PackId,
  options: { asOf: string; roles?: FileReading["packRoles"] },
): PackRun {
  const roles = options.roles ?? ctx.system1.packRoles;
  const readings = roles.pack === pack ? roles.map : undefined;
  return runPackWith(getPack(pack), ctx.dataset, { tableId: ctx.table.id, asOf: options.asOf, readings });
}
