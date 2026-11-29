import "server-only";
import { z } from "zod";
import type { cubeCatalogue } from "@/engine/cube/pick";
import { data, defineAgent, system } from "./agent";

/** Key 1: turns a question into a metric plan on one cube of the file's set or a pack metric. Code executes it. */
export const metricPlanSchema = z.strictObject({
  kind: z.enum(["pack_metric", "cube", "trend", "rule", "none"]),
  /** The cube the plan computes from (cube, trend): one of the catalogue's cube names. */
  cube: z.string().nullable(),
  /** Pack metric id (pack_metric), cube measure or metric name (cube, trend) or audit rule id (rule). */
  target: z.string().nullable(),
  groupBy: z.array(z.string()).max(2),
  filters: z
    .array(z.strictObject({ dimension: z.string(), values: z.array(z.string()).min(1).max(10) }))
    .max(3),
  order: z.enum(["desc", "asc"]).nullable(),
  limit: z.int().min(1).max(50).nullable(),
  /** For trends: the date dimension to order by. */
  over: z.string().nullable(),
  missing: z.array(z.string()).max(5),
});
export type MetricPlan = z.infer<typeof metricPlanSchema>;

export interface PlanKeyInput {
  question: string;
  catalogue: {
    packMetrics: { id: string; label: string; formula: string }[];
    /** Every cube of the file's set: name, subject, what one row is, dimensions, measures and ratios. */
    cubes: ReturnType<typeof cubeCatalogue>;
    /** The pack's audit checks that ran on this file. */
    rules?: { id: string; title: string }[];
  };
  linked: { word: string; kind: string; target: string }[];
}

export const planKey = defineAgent<PlanKeyInput, MetricPlan>({
  role: "plan_key",
  schema: metricPlanSchema,
  system: system(`Translate the question into a metric plan. Use only names from the catalogue.
- The catalogue holds the file's cubes, each on its own subject: what one row is, its dimensions (time levels say their level), measures and ratios. For a cube or trend plan, set cube to the name of the one cube that has the measure and every dimension the question needs; prefer the cube whose subject and row fit the question (an order-level cube for per-order questions, a time cube for periods). A cube with onlyGroupings answers only by those groupings. Otherwise cube is null.
- pack_metric: the question asks for a whole-file metric with a fixed formula (target = its id).
- cube: target = the name of one measure or ratio of that cube (never null), optionally grouped (groupBy dimensions), filtered (filters use dimension names and values from the linked words), ordered and limited for rankings.
- trend: target = the name of one measure of that cube, over = a date dimension of that cube; used for "rising", "falling", "changed".
- rule: the question asks which records one of the audit rules flags, in that rule's words (for example "entries posted by an unusual user" is the rule "Unusual users"); target = the rule id. Code lists the records by the rule's own definition.
- none: no catalogue measure answers it; list in missing what data would be needed.`),
  prompt: ({ question, catalogue, linked }) =>
    [data("catalogue", catalogue), data("linked_values", linked), data("question", question)].join("\n"),
});
