import "server-only";
import { z } from "zod";
import { FIX_TYPES } from "@/engine/verify/findings";
import { data, defineAgent, system } from "./agent";

/**
 * One template for the domain, integrity, formula and statistics specialists. Since Amendment A1 they
 * interpret: code has already found and worded each finding, and the specialist adds what it means, an
 * optional fix from the fixed list, and which other findings explain it (spec §10.7, AC-42).
 */
export const SPECIALISTS = ["domain", "integrity", "formula", "statistics"] as const;
export type Specialist = (typeof SPECIALISTS)[number];

export const interpretationsSchema = z.strictObject({
  interpretations: z
    .array(
      z.strictObject({
        id: z.string(),
        meaning: z.string().max(400),
        fix: z
          .strictObject({
            type: z.enum(FIX_TYPES),
            columns: z.array(z.string()).max(10),
            detail: z.string().max(200).nullable(),
          })
          .nullable(),
        relatedTo: z.array(z.string()).max(5),
      }),
    )
    .max(40),
});
export type Interpretations = z.infer<typeof interpretationsSchema>;

/** A ticked finding as an interpreter sees it: code's claim and measures, never rows. */
export interface FindingBrief {
  id: string;
  tool: string;
  title: string;
  claim: string;
  hits: number;
  where: string[];
  measures: Record<string, number | string | null>;
}

const FOCUS: Record<Specialist, string> = {
  domain:
    "business rules of the detected domain (balances, duplicates, dates, approvals, HR screening flags)",
  integrity:
    "structure, keys, references, totals, coding, spelling variants, mangled identifiers and instruction-like text in cells",
  formula: "spreadsheet formulas: errors, hard-coded constants, inconsistent formulas and short ranges",
  statistics:
    "outliers, trends, change points, relationships, outcome rates and first-digit screens; these are observations, never causes",
};

export const specialist = defineAgent<{ focus: Specialist; findings: FindingBrief[] }, Interpretations>({
  role: "specialist",
  schema: interpretationsSchema,
  system: system(
    "Explain the verified findings in your area. Code found and worded each one; do not restate, change or add findings. For each finding id return: meaning, one or two plain sentences a manager understands on why it matters for anyone using this data, with the placeholder {{hits}} for the count and no other numbers, and never a cause for a statistical pattern; fix, one fix type with the column ids it applies to, or null when none fits (drop_column: the column adds nothing; merge_values: several spellings or codes mean one thing; exclude_from_model: keep it out of any model or comparison; review_rows: a person should look at the rows; recode_missing: placeholders should become empty); relatedTo, the ids of other listed findings that explain this one, or an empty list.",
  ),
  prompt: ({ focus, findings }) => [data("area", FOCUS[focus]), data("findings", findings)].join("\n"),
});
