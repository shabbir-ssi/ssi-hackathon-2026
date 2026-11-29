import "server-only";
import { buildCube } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import { designCubeSet, type BuiltCube, type CubeSetOutcome, type Redo } from "@/engine/cube/design-loop";
import { cubeHints, grainCandidates } from "@/engine/cube/grain";
import { DEFAULT_MIN_GROUP } from "@/engine/cube/suppress";
import { cubeView, type CubeSetView, type DesignAttempt } from "@/engine/cube/view";
import { getPack, type PackRun } from "@/packs";
import { headcountSnapshot } from "@/packs/hr/headcount";
import { log } from "@/lib/log";
import { ask } from "../agents/agent";
import { cubeArchitect, type ArchitectInput } from "../agents/cube-architect";
import type { AuditDeps, Prepared } from "./audit-prepare";

/**
 * Audit stage 3's cube set (spec §5.2 cube architect, AC-17): one Haiku call designs several cubes; code checks
 * and builds each; the rejected ones go back once to Sonnet with code's reasons; any still failing are dropped
 * with their reason. HR adds its code-defined monthly headcount cube. The cube step never fails the audit.
 */
export type CubeSetResult = CubeSetOutcome;

/** HR's derived monthly headcount snapshot: a fixed, code-defined cube (headcount is semi-additive). */
function hrHeadcountCube(run: PackRun, ctx: Prepared, asOf: string): BuiltCube | undefined {
  // Headcount is counted from hire dates; a snapshot file without one has no such cube.
  if (run.pack !== "hr" || !run.map.hire_date) return undefined;
  const table = headcountSnapshot({ dataset: ctx.dataset, table: ctx.table, map: run.map, asOf });
  const definition: CubeDefinition = {
    name: "headcount_by_month",
    subject: "Monthly headcount by department, from hire and leaving dates",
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
    groupingSets: [[], ["month"], ["department"], ["month", "department"]],
  };
  return { definition, cells: buildCube(definition, table), design: "code" };
}

function architectInput(ctx: Prepared, run: PackRun): Omit<ArchitectInput, "redo"> {
  const pack = getPack(run.pack);
  return {
    card: ctx.card,
    table: ctx.table.id,
    pack: {
      id: pack.id,
      rowType: pack.rowType,
      roles: { ...run.map },
      metrics: pack.metrics.map((m) => m.id),
    },
    readings: ctx.system1.readings.map(({ column, measures, packRole }) => ({ column, measures, packRole })),
    grains: grainCandidates(ctx.table),
    ...cubeHints(ctx.table),
  };
}

async function emitCubeEvents(deps: AuditDeps, outcome: CubeSetOutcome): Promise<void> {
  for (const r of outcome.rejections)
    await deps.emit("cube.rejected", "cube_builder", {
      name: r.name,
      attempt: r.attempt,
      problems: r.problems,
    });
  for (const b of outcome.built) {
    const { definition: d } = b;
    await deps.emit("cube.built", "cube_builder", {
      name: d.name ?? d.table,
      attempt: b.design === 2 ? 2 : 1,
      problems: [],
      dimensions: d.dimensions.length,
      measures: d.measures.length,
      cells: b.cells.length,
    });
  }
}

export async function designAndBuild(deps: AuditDeps, ctx: Prepared, run: PackRun): Promise<CubeSetResult> {
  const base = architectInput(ctx, run);
  const propose = async (redo: readonly Redo[]) => {
    try {
      // Haiku designs the set; the cubes code rejects are redone once by Sonnet with code's reasons (AC-17).
      const tier = redo.length > 0 ? "strong" : undefined;
      return (await ask(deps.call, cubeArchitect, { ...base, redo }, tier)).output.cubes;
    } catch (error) {
      // A failed design call leaves the set without those cubes; it never fails the audit.
      log("warn", "cube design call failed", { error: error instanceof Error ? error.name : "unknown" });
      return null;
    }
  };
  const floor = run.pack === "hr" ? DEFAULT_MIN_GROUP : undefined;
  const outcome = await designCubeSet(propose, ctx.table, floor ? { privacyFloor: floor } : {});
  const derived = hrHeadcountCube(run, ctx, deps.asOf);
  const result = derived ? { ...outcome, built: [...outcome.built, derived] } : outcome;
  await emitCubeEvents(deps, result);
  return result;
}

/** The design attempts, as the audit flow and older result screens read them: one per architect call. */
function attemptsOf(set: CubeSetResult): DesignAttempt[] {
  return Array.from({ length: set.designs }, (_, i) => ({
    attempt: i + 1,
    problems: set.rejections
      .filter((r) => r.attempt === i + 1)
      .flatMap((r) => r.problems.map((p) => `${r.name}: ${p}`)),
  }));
}

/** The result's `cube` summary (kept for the audit flow and results stored before cube sets) and `cubes`. */
export function cubeSetViews(set: CubeSetResult) {
  const [primary] = set.built;
  const reason = set.dropped.map((d) => `${d.name}: ${d.reason}`).join("; ");
  const view: CubeSetView = { built: set.built.map((b) => cubeView(b)), dropped: set.dropped };
  return {
    cube: {
      status: primary ? ("built" as const) : ("failed" as const),
      ...(primary
        ? { definition: primary.definition }
        : { reason: `no cube passed code's checks: ${reason}` }),
      attempts: attemptsOf(set),
      sample: primary ? cubeView(primary, 12).sample : [],
    },
    cubes: view,
  };
}
