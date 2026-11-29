import { z } from "zod";
import { formulaParts, parseFormula } from "./formula";

/**
 * CubeDefinition (spec §5.5): one Kimball-style cube over a table, Ossie-shaped. A file gets a set of them, each
 * on its own subject (`name`, `subject`). The cube architect proposes them; code validates each here (shape) and
 * in validate.ts (against the data). `grain` names the columns that identify one row, comma-separated:
 * "employee_id, month". The fields added for the cube set are optional, so definitions stored earlier still load.
 */
const name = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/, "letters, digits and _ only, starting with a letter");
const columnId = z.string().min(1).max(120);

export const FACT_TYPES = ["transaction", "periodic_snapshot", "accumulating_snapshot", "entity"] as const;
export const AGGREGATIONS = ["sum", "count", "count_distinct", "avg", "median", "min", "max"] as const;
/** Calendar levels a date dimension can group by; code adds the coarser levels above the chosen one. */
export const TIME_GRAINS = ["day", "week", "month", "quarter", "year"] as const;
export type TimeGrain = (typeof TIME_GRAINS)[number];
export const ADDITIVITY = ["additive", "semi_additive", "non_additive"] as const;

const dimensionSchema = z.strictObject({
  name,
  column: columnId,
  hierarchy: z.array(name).max(5).optional(),
  topN: z.int().min(1).max(49).optional(),
  timeGrain: z.enum(TIME_GRAINS).optional(),
});

const measureSchema = z.strictObject({
  name,
  column: columnId,
  agg: z.enum(AGGREGATIONS),
  additivity: z.enum(ADDITIVITY),
  semiAdditiveRollup: z.enum(["period_end", "average"]).optional(),
});

const metricSchema = z.strictObject({
  name,
  formula: z.string().min(1).max(200),
  parts: z.array(name).min(1).max(10),
});

/** The shape alone: what the cube architect is asked to produce. */
export const cubeDefinitionShape = z.strictObject({
  /** A short identifier for the cube within its file's set: "sales_by_product". */
  name: name.optional(),
  /** What the cube is about, in a few plain words: "Order lines by product and category". */
  subject: z.string().min(1).max(120).optional(),
  table: z.string().min(1),
  /** Rolls the table up to one row per value of this column (order lines → orders) before the cube is built. */
  rollup: z.strictObject({ by: columnId }).optional(),
  grain: z.string().min(1).max(500),
  factType: z.enum(FACT_TYPES),
  dimensions: z.array(dimensionSchema).max(12),
  measures: z.array(measureSchema).min(1).max(20),
  metrics: z.array(metricSchema).max(20),
  groupingSets: z.array(z.array(name).max(4)).min(1).max(16),
  privacy: z.strictObject({ minGroupSize: z.int().min(2).max(50) }).optional(),
});

/** The shape plus cross-references (unique names, known dimensions, formula parts): what code accepts. */
export const cubeDefinitionSchema = cubeDefinitionShape.superRefine((def, ctx) => {
  for (const problem of shapeProblems(def)) ctx.addIssue({ code: "custom", message: problem });
});

export type CubeDefinition = z.infer<typeof cubeDefinitionSchema>;
export type Dimension = CubeDefinition["dimensions"][number];
export type Measure = CubeDefinition["measures"][number];
export type Metric = CubeDefinition["metrics"][number];

export const grainColumns = (def: Pick<CubeDefinition, "grain">) =>
  def.grain
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);

function formulaProblems(metric: Metric, measures: ReadonlySet<string>): string[] {
  try {
    const used = formulaParts(parseFormula(metric.formula));
    const undeclared = used.filter((p) => !metric.parts.includes(p));
    const unknown = metric.parts.filter((p) => !measures.has(p));
    return [
      ...undeclared.map((p) => `metric ${metric.name} uses ${p}, which is not in its parts`),
      ...unknown.map((p) => `metric ${metric.name} part ${p} is not a measure`),
    ];
  } catch (error) {
    return [`metric ${metric.name}: ${error instanceof Error ? error.message : "invalid formula"}`];
  }
}

/** Cross-references the schema alone cannot express: unique names, known references, sane rollups. */
function shapeProblems(def: Omit<CubeDefinition, never>): string[] {
  const names = [...def.dimensions, ...def.measures, ...def.metrics].map((x) => x.name);
  const dimensions = new Set(def.dimensions.map((d) => d.name));
  const measures = new Set(def.measures.map((m) => m.name));
  return [
    ...names.filter((n, i) => names.indexOf(n) !== i).map((n) => `name ${n} is used twice`),
    ...def.groupingSets
      .flat()
      .flatMap((d) => (dimensions.has(d) ? [] : [`grouping set uses unknown dimension ${d}`])),
    ...def.measures.flatMap((m) =>
      m.additivity === "semi_additive" && !m.semiAdditiveRollup
        ? [`semi-additive measure ${m.name} needs semiAdditiveRollup (period_end or average)`]
        : [],
    ),
    ...def.metrics.flatMap((m) => formulaProblems(m, measures)),
    ...(grainColumns(def).length === 0 ? ["grain names no columns"] : []),
  ];
}
