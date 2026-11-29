import { grainColumns, type CubeDefinition } from "./definition";
import { cubeName, valueNames, type MetricPlan, type PlanCube } from "./plan-result";

/**
 * Which cube of the set a plan runs on (spec §5.3 Ask step 5). Key 1 names it; code checks that the cube has the
 * plan's measure and every dimension it groups, filters or orders by. With no name, code takes the first cube
 * that has them all. The catalogue is what key 1 sees of the set: names, grains, dimensions and measures.
 */
function missingFrom(def: CubeDefinition, plan: MetricPlan): string[] {
  const dimensions = new Set(def.dimensions.map((d) => d.name));
  const wanted = [
    ...plan.groupBy,
    ...plan.filters.map((f) => f.dimension),
    ...(plan.over ? [plan.over] : []),
  ];
  const target = plan.target ?? "";
  const measure = valueNames(def).includes(target) ? [] : [target];
  return [...measure, ...wanted.filter((d) => !dimensions.has(d))];
}

export type Picked = { cube: PlanCube } | { reason: string; missing: string[] };

export function pickCube(plan: MetricPlan, cubes: readonly PlanCube[]): Picked {
  if (cubes.length === 0) return { reason: "this file has no cube yet", missing: [] };
  if (!plan.target) return { reason: "the metric plan names no measure", missing: [] };
  if (plan.cube) {
    const named = cubes.find((c) => cubeName(c.def) === plan.cube);
    if (!named) return { reason: `this file has no cube named ${plan.cube}`, missing: [] };
    const missing = missingFrom(named.def, plan);
    return missing.length === 0
      ? { cube: named }
      : { reason: `the cube ${plan.cube} has no ${missing.join(", ")}`, missing };
  }
  const fit = cubes.find((c) => missingFrom(c.def, plan).length === 0);
  if (fit) return { cube: fit };
  const missing = missingFrom(cubes[0]?.def as CubeDefinition, plan);
  return { reason: `no cube has ${missing.join(", ")}`, missing };
}

/** What one row of a cube stands for, in code's words. */
export function rowMeaning(def: CubeDefinition): string {
  const grain = grainColumns(def).join(" + ");
  return def.rollup ? `one ${def.rollup.by} (file rows rolled up by ${def.rollup.by})` : `one ${grain}`;
}

/** Key 1's view of the set: no cells, no values; only names, grains and what each cube can group and total. */
export function cubeCatalogue(cubes: readonly PlanCube[], tableId: string) {
  return cubes.map(({ def }) => ({
    name: cubeName(def),
    subject: def.subject ?? def.table,
    rowMeans: rowMeaning(def),
    dimensions: def.dimensions.map((d) =>
      d.timeGrain ? { name: d.name, level: d.timeGrain } : { name: d.name },
    ),
    measures: def.measures.map((m) => ({ name: m.name, agg: m.agg })),
    ratios: def.metrics.map((m) => m.name),
    // A derived cube is read from its stored groupings only.
    ...(def.table === tableId ? {} : { onlyGroupings: def.groupingSets }),
  }));
}
