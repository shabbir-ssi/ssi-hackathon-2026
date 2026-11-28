import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/**
 * The one retry AC-41 allows: sentences that stated a number code did not compute go back to the role that
 * wrote them, to be restated without it. Used at most once per stage, and only when something failed.
 */
export const restatedSchema = z.strictObject({
  texts: z.array(z.strictObject({ id: z.string(), text: z.string().max(400) })).max(60),
});
export type Restated = z.infer<typeof restatedSchema>;

export interface RestateInput {
  texts: { id: string; text: string }[];
}

export const restater = (role: "ai_analyst" | "specialist") =>
  defineAgent<RestateInput, Restated>({
    role,
    schema: restatedSchema,
    system: system(
      "Restate each sentence without any number: no digits, no percentages, no number words standing for a data value. Keep the meaning, keep each id, and keep a placeholder such as {{hits}} exactly as written. One sentence each.",
    ),
    prompt: ({ texts }) => data("sentences", texts),
  });
