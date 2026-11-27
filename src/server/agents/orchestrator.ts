import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/**
 * Plans the audit. The pack's checks always run; the orchestrator chooses which specialists review the
 * results and which extra catalogue calls (statistics, integrity) are worth running on this file.
 */
export const SPECIALISTS = ["domain", "integrity", "formula", "statistics"] as const;
export type Specialist = (typeof SPECIALISTS)[number];

export const auditPlanSchema = z.strictObject({
  specialists: z.array(z.enum(SPECIALISTS)).min(1).max(4),
  extraCalls: z.array(z.string()).max(20),
  rationale: z.string().max(400),
});
export type AuditPlan = z.infer<typeof auditPlanSchema>;

export interface PlanInput {
  card: string;
  cube: string;
  isSpreadsheet: boolean;
  /** Optional calls code can run: id, tool, column and family. */
  candidates: { id: string; tool: string; title: string; family: string }[];
}

export const orchestrator = defineAgent<PlanInput, AuditPlan>({
  role: "orchestrator",
  schema: auditPlanSchema,
  system: system(
    "Plan the audit. Choose the specialists that should review results: domain (business rules) always; integrity for keys, references and totals; formula only when the file is a spreadsheet with formulas; statistics when there are numeric or dated columns worth testing for outliers and trends. From the candidate calls, choose up to 20 ids that are most likely to reveal real problems in this file, preferring amounts, dates and key columns. Explain the plan in one or two sentences without numbers.",
  ),
  prompt: ({ card, cube, isSpreadsheet, candidates }) =>
    [
      data("is_spreadsheet", isSpreadsheet),
      data("candidates", candidates),
      data("cube", cube),
      data("data_card", card),
    ].join("\n"),
});
