import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/** Key 1: turns a question into a metric plan over the cube and pack metrics. Code executes the plan. */
export const metricPlanSchema = z.strictObject({
  kind: z.enum(["pack_metric", "cube", "trend", "rule", "none"]),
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
    measures: string[];
    metrics: string[];
    dimensions: string[];
    /** The pack's audit checks that ran on this file. */
    rules?: { id: string; title: string }[];
  };
  linked: { word: string; kind: string; target: string }[];
}

export const planKey = defineAgent<PlanKeyInput, MetricPlan>({
  role: "plan_key",
  schema: metricPlanSchema,
  system: system(`Translate the question into a metric plan. Use only names from the catalogue.
- pack_metric: the question asks for a whole-file metric with a fixed formula (target = its id).
- cube: a measure or ratio, optionally grouped (groupBy dimensions), filtered (filters use dimension names and values from the linked words), ordered and limited for rankings.
- trend: a measure over time (over = the date dimension); used for "rising", "falling", "changed".
- rule: the question asks which records one of the audit rules flags, in that rule's words (for example "entries posted by an unusual user" is the rule "Unusual users"); target = the rule id. Code lists the records by the rule's own definition.
- none: no catalogue measure answers it; list in missing what data would be needed.`),
  prompt: ({ question, catalogue, linked }) =>
    [data("catalogue", catalogue), data("linked_values", linked), data("question", question)].join("\n"),
});
