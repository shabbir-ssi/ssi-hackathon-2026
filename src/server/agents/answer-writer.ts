import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/** Puts a verified result into one or two sentences, with placeholders that code fills from the result. */
export const answerTextSchema = z.strictObject({ text: z.string().max(500) });
export type AnswerText = z.infer<typeof answerTextSchema>;

export interface WriterInput {
  question: string;
  /** Placeholders the writer may use, e.g. {{r1.total_spend}}, with what each holds. */
  placeholders: { key: string; meaning: string }[];
  interpretation: Record<string, string>;
}

export const answerWriter = defineAgent<WriterInput, AnswerText>({
  role: "answer_writer",
  schema: answerTextSchema,
  system: system(
    "Answer the question in one or two plain sentences, using the placeholders for every number (never digits). Mention the interpretation when it narrows the question (period, filter, definition). Do not add advice or speculation.",
  ),
  prompt: ({ question, placeholders, interpretation }) =>
    [
      data("interpretation", interpretation),
      data("placeholders", placeholders),
      data("question", question),
    ].join("\n"),
});
