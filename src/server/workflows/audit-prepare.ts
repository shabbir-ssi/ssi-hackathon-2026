import "server-only";
import { buildCube, type CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import { designCube, type DesignAttempt } from "@/engine/cube/design-loop";
import type { Dataset, Table } from "@/engine/dataset/types";
import { buildDataCard } from "@/engine/profile/card";
import { buildFactSheet, type FactSheet } from "@/engine/profile/fact-sheet";
import { optionalCalls } from "@/engine/tools/candidates";
import type { ToolCall } from "@/engine/verify/verifier";
import { getPack, PACKS, packSignal, runPack, type PackId, type PackRun } from "@/packs";
import { headcountSnapshot } from "@/packs/hr/headcount";
import { BudgetError } from "@/lib/errors";
import type { Caller } from "../ai/provider";
import { ask } from "../agents/agent";
import { cubeArchitect } from "../agents/cube-architect";
import { domainClassifier } from "../agents/domain-classifier";
import { orchestrator, type AuditPlan } from "../agents/orchestrator";
import { semanticTyper, type ColumnSemantics } from "../agents/semantic-typer";
import type { EventType } from "../db/queries/events";
import { decideDomain, overrideDomain, primaryTable, type DomainDecision } from "./domain";

/** Audit steps 1–5 (spec §5.3): profile, classify, design and build the cube, plan. */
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

export async function prepare(deps: AuditDeps, raw: Dataset): Promise<Prepared> {
  const first = buildDataCard(await buildFactSheet(raw));
  const typed = await typeColumns(deps, raw, first.text);
  const sheet = await buildFactSheet(typed);
  const card = buildDataCard(sheet);
  const table = primaryTable(typed.tables);
  if (!table) throw new Error("the dataset has no tables");
  await deps.emit("dataset.profiled", "profiler", {
    hash: sheet.hash,
    tables: typed.tables.length,
    cardTokens: card.tokens,
    withheld: card.withheld.length,
  });
  return { dataset: typed, table, sheet, card: card.text };
}

export async function classify(deps: AuditDeps, ctx: Prepared, override?: PackId): Promise<DomainDecision> {
  if (override) {
    const decision = overrideDomain(override, ctx.table);
    await deps.emit("domain.overridden", "user", { pack: decision.pack });
    return decision;
  }
  const signals = Object.fromEntries(
    [...PACKS.values()].map((p) => [p.id, Math.round(packSignal(p, ctx.table) * 100) / 100]),
  );
  const packs = [...PACKS.values()].map((p) => ({ id: p.id, label: p.label, rowType: p.rowType }));
  const { output } = await ask(deps.call, domainClassifier, { card: ctx.card, signals, packs });
  const decision = decideDomain(output, ctx.table);
  await deps.emit("domain.classified", "domain_classifier", { ...decision });
  return decision;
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
  const derived = run.pack === "hr" ? hrHeadcountCube(run, ctx, deps.asOf) : undefined;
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

export function packRunFor(ctx: Prepared, decision: DomainDecision, asOf: string): PackRun {
  return runPack(getPack(decision.pack), ctx.dataset, ctx.table.id, asOf);
}

export interface PlannedCalls {
  plan: AuditPlan;
  optional: ToolCall[];
}

export async function planAudit(deps: AuditDeps, ctx: Prepared, cube: CubeResult): Promise<PlannedCalls> {
  const optional = optionalCalls(ctx.dataset);
  const cubeText = cube.definition
    ? JSON.stringify({
        grain: cube.definition.grain,
        measures: cube.definition.measures.map((m) => m.name),
        dimensions: cube.definition.dimensions.map((d) => d.name),
      })
    : "no cube";
  const candidates = optional.map((c) => ({ id: c.id, tool: c.tool, title: c.title, family: c.tool }));
  const { output } = await ask(deps.call, orchestrator, {
    card: ctx.card,
    cube: cubeText,
    isSpreadsheet: (ctx.dataset.formulas?.length ?? 0) > 0,
    candidates,
  });
  const known = new Set(optional.map((c) => c.id));
  const plan = {
    ...output,
    extraCalls: output.extraCalls.filter((id) => known.has(id)),
    specialists: [...new Set(["domain" as const, ...output.specialists])],
  };
  return { plan, optional };
}
