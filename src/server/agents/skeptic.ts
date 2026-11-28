import "server-only";
import { z } from "zod";
import { SEVERITIES } from "@/engine/verify/severity";
import { data, defineAgent, system } from "./agent";

/**
 * Challenges the findings code found on its own, with their measures and the profile of the columns they
 * name. It may keep, lower or reject (never raise) and always gives a reason. It never sees or hides AI results.
 */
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
    measures: Record<string, number | string | null>;
  }[];
  /** Profile lines of the columns the findings name (no values from masked columns). */
  columns: { column: string; type: string; distinct: number; filled: number; range?: string }[];
}

export const skeptic = defineAgent<SkepticInput, Verdicts>({
  role: "skeptic",
  schema: verdictsSchema,
  system: system(
    "Act as a sceptical senior auditor. Each finding was found and measured by code; use its measures and the profile of the columns it names. For each finding decide: keep it; downgrade it (give the lower severity) when it is real but matters less than stated; or reject it when the evidence does not support the claim or it is an expected feature of this kind of data (for example weekend entries in a business that trades at weekends). Give a reason of at most 20 words every time. You may never raise a severity.",
  ),
  prompt: ({ card, findings, columns }) =>
    [data("findings", findings), data("column_profile", columns), data("data_card", card)].join("\n"),
});
