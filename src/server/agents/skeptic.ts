import "server-only";
import { z } from "zod";
import { SEVERITIES } from "@/engine/verify/severity";
import { data, defineAgent, system } from "./agent";

/** Challenges proven findings. It may keep, lower or reject – never raise – and always gives a reason. */
export const verdictsSchema = z.strictObject({
  verdicts: z
    .array(
      z.strictObject({
        id: z.string(),
        verdict: z.enum(["keep", "downgrade", "reject"]),
        severity: z.enum(SEVERITIES).nullable(),
        reason: z.string().min(3).max(400),
      }),
    )
    .max(60),
});
export type Verdicts = z.infer<typeof verdictsSchema>;

export interface SkepticInput {
  card: string;
  findings: {
    id: string;
    tool: string;
    title: string;
    claim: string;
    severity: string;
    hits: number;
    where: string[];
  }[];
}

export const skeptic = defineAgent<SkepticInput, Verdicts>({
  role: "skeptic",
  schema: verdictsSchema,
  system: system(
    "Act as a sceptical senior auditor. For each finding decide: keep it; downgrade it (give the lower severity) when it is real but matters less than stated; or reject it when the evidence does not support the claim or it is an expected feature of this kind of data (for example weekend entries in a business that trades at weekends). Give a reason of at most 20 words every time. You may never raise a severity.",
  ),
  prompt: ({ card, findings }) => [data("findings", findings), data("data_card", card)].join("\n"),
});
