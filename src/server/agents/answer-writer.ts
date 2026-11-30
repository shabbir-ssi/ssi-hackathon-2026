import "server-only";
import { z } from "zod";
import { askSystem, data, defineAgent } from "./agent";

/** Puts the query's result into one or two sentences, with placeholders that code fills from the result. */
export const answerTextSchema = z.strictObject({ text: z.string().max(800) });
export type AnswerText = z.infer<typeof answerTextSchema>;

export interface WriterInput {
  question: string;
  /** Placeholders the writer may use, e.g. {{r1.total_spend}}, with what each holds. */
  placeholders: { key: string; meaning: string }[];
  /** The query code ran, so the writer can say what it measured (period, filter, definition). */
  sql: string;
}

export const answerWriter = defineAgent<WriterInput, AnswerText>({
  role: "answer_writer",
  schema: answerTextSchema,
  system: askSystem(
    "Answer the question in one or two plain sentences, using the placeholders for every number and data value (never digits). The query shows how the answer was worked out: mention a filter, period or definition it applied when that narrows the question. When the result lists several rows, summarise it and let the table below show them. Do not add advice or speculation.",
  ),
  prompt: ({ question, placeholders, sql }) =>
    [data("query", sql), data("placeholders", placeholders), data("question", question)].join("\n"),
});
