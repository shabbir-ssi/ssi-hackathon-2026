import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/** Runs once, only when the two keys disagree: picks the key that answered the question asked, or asks the user. */
export const reconciliationSchema = z.strictObject({
  outcome: z.enum(["plan", "sql", "ask_user"]),
  reason: z.string().max(500),
  clarify: z
    .strictObject({ question: z.string().max(160), choices: z.array(z.string().max(80)).min(2).max(4) })
    .nullable(),
});
export type Reconciliation = z.infer<typeof reconciliationSchema>;

export interface ArbiterInput {
  question: string;
  plan: { description: string; rows: unknown[] };
  sql: { query: string; rows: unknown[] };
}

export const arbiter = defineAgent<ArbiterInput, Reconciliation>({
  role: "arbiter",
  schema: reconciliationSchema,
  system: system(
    "Two independent methods answered the same question differently. Decide which one answered the question that was actually asked (different filters, periods, grouping or aggregation usually explain the gap). Choose `plan` or `sql` with the reason, or `ask_user` with a clarifying question and choices when the question itself is ambiguous. Do not compute a new number.",
  ),
  prompt: ({ question, plan, sql }) =>
    [data("plan_key", plan), data("sql_key", sql), data("question", question)].join("\n"),
});
