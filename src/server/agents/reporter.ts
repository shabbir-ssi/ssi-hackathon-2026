import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/** Writes the audit summary with placeholders only; code fills the numbers and the grounding check verifies them. */
export const reportSchema = z.strictObject({
  headline: z.string().max(240),
  summary: z.string().max(2000),
  questions: z.array(z.string().max(240)).length(3),
});
export type Report = z.infer<typeof reportSchema>;

export interface ReporterInput {
  domain: string;
  findings: { id: string; severity: string; claim: string }[];
  /** Placeholders the reporter may use, e.g. {{finding.f1.hits}}, with what each one means. */
  placeholders: { key: string; meaning: string }[];
  /** Feedback from a failed grounding check, empty on the first attempt. */
  feedback: readonly string[];
}

export const reporter = defineAgent<ReporterInput, Report>({
  role: "reporter",
  schema: reportSchema,
  system: system(
    "Write the audit report for a busy manager. headline: one sentence of at most 15 words on the most important result. summary: at most 150 words, most severe findings first, each statement tied to a finding; when you need a number use one of the offered placeholders exactly, never digits. Describe findings by what they are, never by their ids (f1, f2…). Say plainly when the file looks clean. questions: three questions worth asking about this data next. If feedback is given, fix what it lists.",
  ),
  prompt: ({ domain, findings, placeholders, feedback }) =>
    [
      data("domain", domain),
      data("feedback", feedback.length ? feedback : "none"),
      data("placeholders", placeholders),
      data("findings", findings),
    ].join("\n"),
});
