import "server-only";
import { buildCube, type CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import { designCube, type DesignAttempt } from "@/engine/cube/design-loop";
import type { Dataset, Table } from "@/engine/dataset/types";
import { buildDataCard } from "@/engine/profile/card";
import { buildFactSheet, type FactSheet } from "@/engine/profile/fact-sheet";
import { getPack, PACKS, packSignal, runPackAvailable, type PackId, type PackRun } from "@/packs";
import { headcountSnapshot } from "@/packs/hr/headcount";
import { BudgetError } from "@/lib/errors";
import type { Caller } from "../ai/provider";
import { ask } from "../agents/agent";
import { cubeArchitect } from "../agents/cube-architect";
import { domainClassifier } from "../agents/domain-classifier";
import { semanticTyper, type ColumnSemantics } from "../agents/semantic-typer";
import type { EventType } from "../db/queries/events";
import { needsChoice, overrideDomain, primaryTable, type FirstPick } from "./domain";

/** Audit stages 1–3 (spec §10.8): profile, column meanings and the first domain pick, then the cube. */
export interface AuditDeps {
  call: Caller;
  emit: (type: EventType, by: string, data?: Record<string, unknown>) => Promise<void>;
  asOf: string;
}

export interface Prepared {
  dataset: Dataset;
  table: Table;
  sheet: FactSheet;
  card: string;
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

/** Applies the typer's business semantics to non-personal columns (personal columns keep their mask labels). */
export function applySemantics(dataset: Dataset, semantics: ColumnSemantics): Dataset {
  const key = (t: string, c: string) => `${t}\u0000${c}`;
  const chosen = new Map(semantics.columns.map((s) => [key(s.table, s.column), s.semantic]));
  return {
    ...dataset,
    tables: dataset.tables.map((t) => ({
      ...t,
      columns: t.columns.map((c) => {
        const semantic = chosen.get(key(t.id, c.id));
        return semantic && !c.masked && !c.specialCategory ? { ...c, semantic } : c;
      }),
    })),
  };
}

/**
 * Column meanings are hints, not a gate: if the typer's replies stay unusable (e.g. a very wide workbook
 * overflows the token limit even after retries), the audit continues on the physical types alone.
 */
async function typeColumns(deps: AuditDeps, raw: Dataset, card: string): Promise<Dataset> {
  // Any failure (invalid or cut-off replies, a timeout, a gateway error) skips the hints; only the spending cap
  // stops the audit here, because every later step would hit it too.
  let reason = "";
  const typing = await ask(deps.call, semanticTyper, { card }).catch((error: unknown) => {
    if (error instanceof BudgetError) throw error;
    reason = error instanceof Error ? error.message.slice(0, 200) : "no usable reply";
    return null;
  });
  if (!typing) await deps.emit("semantics.skipped", "semantic_typer", { reason });
  return applySemantics(raw, typing?.output ?? { columns: [] });
}

/** The Domain classifier's fast first pick (§10.6 step 1): it starts the cube design and decides nothing. */
async function firstPick(deps: AuditDeps, card: string, table: Table): Promise<FirstPick> {
  const signals = Object.fromEntries(
    [...PACKS.values()].map((p) => [p.id, Math.round(packSignal(p, table) * 100) / 100]),
  );
  const packs = [...PACKS.values()].map((p) => ({ id: p.id, label: p.label, rowType: p.rowType }));
  const { output } = await ask(deps.call, domainClassifier, { card, signals, packs });
  return { pack: output.pack, confidence: output.confidence, reasons: output.reasons };
}

export interface Start {
  ctx: Prepared;
  /** Null when the user picked the domain. */
  first: FirstPick | null;
}

/**
 * Stages 1 and 2: profile, then the Semantic typer and the Domain classifier side by side. `live` is set by
 * a run that stops to ask when the first pick is unsure or Generic (§9 #40), so the event can say it will.
 */
export async function prepare(
  deps: AuditDeps,
  raw: Dataset,
  override?: PackId,
  live = false,
): Promise<Start> {
  const draft = buildDataCard(await buildFactSheet(raw));
  const rawTable = primaryTable(raw.tables);
  if (!rawTable) throw new Error("the dataset has no tables");
  // A pack picked by hand is refused before any model call when its required columns are missing (AC-21).
  if (override) overrideDomain(override, rawTable);
  const [typed, first] = await together<[Dataset, FirstPick | null]>([
    typeColumns(deps, raw, draft.text),
    override ? Promise.resolve(null) : firstPick(deps, draft.text, rawTable),
  ]);
  const sheet = await buildFactSheet(typed);
  const card = buildDataCard(sheet);
  const table = primaryTable(typed.tables) ?? rawTable;
  await deps.emit("dataset.profiled", "profiler", {
    hash: sheet.hash,
    tables: typed.tables.length,
    cardTokens: card.tokens,
    withheld: card.withheld.length,
  });
  if (first) {
    const askUser = live && needsChoice(first);
    const data = { ...first, firstPick: true, ...(askUser ? { askUser, suggested: first.pack } : {}) };
    await deps.emit("domain.classified", "domain_classifier", data);
  } else await deps.emit("domain.overridden", "user", { pack: override });
  return { ctx: { dataset: typed, table, sheet, card: card.text }, first };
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
      feedback,
    };
    return (await ask(deps.call, cubeArchitect, input)).output;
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

/** The pack's checks and metrics on this table; whatever lacks its columns is listed as not run (AC-47). */
export function packRunFor(ctx: Prepared, pack: PackId, asOf: string): PackRun {
  return runPackAvailable(getPack(pack), ctx.dataset, ctx.table.id, asOf);
}
