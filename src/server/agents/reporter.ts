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
    `Write the audit report for a busy manager, in plain words.
- headline: one sentence of at most 15 words on the most important verified result.
- summary: at most 120 words on the verified results only (mark "verified"), most severe first; results are listed in that order. Name at most the ten most severe; give any others as counts by severity with the count placeholders. No sentences about the report itself. Say what each one means for the business ("one journal entry is out of balance", "two orders were entered twice"), never the check's wording such as "row(s) break the rule". Use a finding's hits placeholder only as a count of rows or records. When a metric shows the size of a problem (for example the net balance of a ledger that does not balance), give it. Results whose mark is not "verified" are shown to the reader on their own, so leave them out of the summary. Say plainly when there are no verified findings.
- cleanBill: one sentence from the coverage placeholders, in this form: "Code planned {{coverage.checks}} checks: {{coverage.passed}} ran and found nothing, {{coverage.flagged}} flagged something and {{coverage.not_run}} could not run."
- analysis: at most 80 words on what the analysis placeholders show (the file's size, the outcome, the most related pair). A relationship is an association, never a cause. State only what a placeholder shows; no general remarks.
- questions: three questions worth asking about this data next.
Every sentence must follow from the results and placeholders given: no causes, no guesses, no judgement of a person. When you need a number use one of the offered placeholders exactly, never digits. Describe results by what they are, never by their ids (f1, a1…). If feedback is given, fix what it lists.`,
  ),
  prompt: ({ domain, results, placeholders, feedback }) =>
    [
      data("domain", domain),
      data("feedback", feedback.length ? feedback : "none"),
      data("placeholders", placeholders),
      data("results", results),
    ].join("\n"),
});
