import { ofRole, role, ROLES, ruleCheck } from "../common";
import { average, daysBetween, percent, rowsWhere, sumAt, values } from "../measures";
import type { PackContext, Pack } from "../types";

/** Sales pipeline: one row per opportunity, an accumulating snapshot of its stage dates. */

const WON = /won/i;
const LOST = /lost/i;
export const CLOSED_STAGES = ["Closed Won", "Closed Lost", "Won", "Lost"];

const stage = (c: PackContext, test: RegExp) =>
  rowsWhere(c, "stage", (v) => typeof v === "string" && test.test(v));

export const salesPipeline: Pack = {
  id: "sales-pipeline",
  label: "Sales pipeline",
  rowType: "accumulating snapshot",
  roles: [
    role("opportunity", "Opportunity", /opportunity|deal|opp_?id/i, { required: true }),
    role("stage", "Stage", /stage|status/i, { required: true }),
    ofRole("amount", "Amount", ROLES.amount),
    role("created_date", "Created date", /created|open_date|start_date/i, { type: "date" }),
    role("close_date", "Close date", /close_date|closed_date|won_date/i, { type: "date" }),
    role("owner", "Owner", /owner|rep|salesperson/i),
  ],
  checks: [
    ruleCheck("Stage dates out of order", ["created_date", "close_date"], (m) => ({
      kind: "compare",
      left: m.close_date,
      op: ">=",
      right: m.created_date,
    })),
    ruleCheck("Closed without a close date", ["stage", "close_date"], (m) => ({
      kind: "required_if",
      when: m.stage,
      equals: CLOSED_STAGES,
      then: m.close_date,
    })),
  ],
  metrics: [
    {
      id: "win_rate",
      label: "Win rate",
      formula: "won ÷ (won + lost) × 100",
      needs: ["stage"],
      compute: (c) => percent(stage(c, WON).length, stage(c, WON).length + stage(c, LOST).length),
    },
    {
      id: "cycle_days",
      label: "Average sales cycle",
      formula: "mean(close date − created date) over closed deals, in days",
      needs: ["created_date", "close_date"],
      compute: (c) => {
        const closed = new Set([...stage(c, WON), ...stage(c, LOST)]);
        return average(daysBetween(c, "created_date", "close_date", closed));
      },
    },
    {
      id: "open_pipeline",
      label: "Open pipeline",
      formula: "Σ amount of deals not won or lost",
      needs: ["stage", "amount"],
      compute: (c) => {
        const closed = new Set([...stage(c, WON), ...stage(c, LOST)]);
        return sumAt(
          c,
          "amount",
          Array.from({ length: c.table.rows }, (_, r) => r).filter((r) => !closed.has(r)),
        );
      },
    },
    {
      id: "pipeline_by_stage",
      label: "Deals by stage",
      formula: "count of deals per stage",
      needs: ["stage"],
      compute: (c) => {
        const out: Record<string, number> = {};
        for (const v of values(c, "stage")) if (v !== null) out[String(v)] = (out[String(v)] ?? 0) + 1;
        return out;
      },
    },
  ],
  questions: [
    "What is our win rate?",
    "How long does a deal take to close?",
    "How much open pipeline is there by stage?",
    "Which rep has the highest win rate?",
    "Are any closed deals missing a close date?",
  ],
};
