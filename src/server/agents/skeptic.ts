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
    /** System 1's applicability label, when the check declares a precondition and the answer was sure. */
    applicability?: "applies" | "likely_not_applicable";
  }[];
  /** Profile lines of the columns the findings name (no values from masked columns). */
  columns: { column: string; type: string; distinct: number; filled: number; range?: string }[];
}

export const skeptic = defineAgent<SkepticInput, Verdicts>({
  role: "skeptic",
  schema: verdictsSchema,
  system: system(
    "Act as a sceptical senior auditor. Each finding was found and measured by code; use its measures and the profile of the columns it names. For each finding decide: keep it; downgrade it (give the lower severity) when it is real but matters less than stated; or reject it when the evidence does not support the claim or it is an expected feature of this kind of data (for example weekend entries in a business that trades at weekends). Give a reason of at most 20 words every time. You may never raise a severity. A finding labelled likely_not_applicable is one where System 1 judged the check's precondition probably does not hold for this column (for example a capped value screened by Benford); weigh it, but decide from the evidence. Code set each severity by this rubric: critical = moves a key metric by 1% or more, or makes the data unusable; high = affects 5% or more of rows, or a key column (an id, an entry, a balance), or is a regulatory screening flag; medium = limited reach; low = a practice issue; observation = a statistical pattern. Few rows do not make a problem on a key column, a balance or a screening flag less serious: lower a severity only when the rubric's reason for it does not hold. An outlier's detail gives the value against its median (or its group's median, such as the same product's price); groups_with_one_value counts groups whose values all agree, which shows consistency, not a weak test.",
  ),
  prompt: ({ card, findings, columns }) =>
    [data("findings", findings), data("column_profile", columns), data("data_card", card)].join("\n"),
});
