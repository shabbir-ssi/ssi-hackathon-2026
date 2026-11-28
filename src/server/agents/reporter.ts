import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/** Writes the audit summary with placeholders only; code fills the numbers and the grounding check verifies them. */
export const reportSchema = z.strictObject({
  headline: z.string().max(240),
  summary: z.string().max(2000),
  /** What was checked and came back clean, in one sentence. */
  cleanBill: z.string().max(300),
  /** What the analysis block shows, in at most 120 words. */
  analysis: z.string().max(1200),
  questions: z.array(z.string().max(240)).length(3),
});
export type Report = z.infer<typeof reportSchema>;

export interface ReporterInput {
  domain: string;
  /** Every result with its mark: ticked ones carry a severity, AI results without a tick do not. */
  results: { id: string; mark: string; origin: string; severity?: string; claim: string }[];
  /** Placeholders the reporter may use, e.g. {{finding.f1.hits}}, with what each one means. */
  placeholders: { key: string; meaning: string }[];
  /** Feedback from a failed grounding check, empty on the first attempt. */
  feedback: readonly string[];
}

export const reporter = defineAgent<ReporterInput, Report>({
  role: "reporter",
  schema: reportSchema,
  system: system(
    "Write the audit report for a busy manager. headline: one sentence of at most 15 words on the most important result. summary: at most 150 words, most severe verified findings first, each statement tied to a result; a result whose mark is not `verified` is the AI's reading that code could not confirm, so say so when you mention one. cleanBill: one sentence on what code checked and found in order, using the coverage placeholders. analysis: at most 120 words on what the analysis placeholders show about the file (size, the outcome, the strongest relationship); associations, never causes. When you need a number use one of the offered placeholders exactly, never digits. Describe results by what they are, never by their ids (f1, a1…). Say plainly when the file looks clean. questions: three questions worth asking about this data next. If feedback is given, fix what it lists.",
  ),
  prompt: ({ domain, results, placeholders, feedback }) =>
    [
      data("domain", domain),
      data("feedback", feedback.length ? feedback : "none"),
      data("placeholders", placeholders),
      data("results", results),
    ].join("\n"),
});
