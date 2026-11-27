import type { Cell } from "@/engine/dataset/types";
import { role, ruleCheck } from "../common";
import { average, DAY_MS, percent, toTime, truthy, values } from "../measures";
import type { PackContext, Pack } from "../types";
import { activeOn, monthEnds } from "./headcount";

/**
 * HR (spec §5.9.4–5.9.5): an employee list. Aggregates only; the pack never scores, ranks or names a person,
 * and the HR tools hide any group under 5 people.
 */

const VOLUNTARY = /^\s*(voluntary|resign)/i;
const INVOLUNTARY = /involuntary|dismiss|redundan|terminat|layoff/i;

const yearBefore = (asOf: string) => {
  const [y = 0, m = 1, d = 1] = asOf.split("-").map(Number);
  return new Date(Date.UTC(y - 1, m - 1, d)).toISOString().slice(0, 10);
};

/** Rows that left in the 12 months up to the as-of date, optionally only those whose exit type matches. */
function separations(c: PackContext, type?: RegExp): number[] {
  const from = toTime(yearBefore(c.asOf));
  const to = toTime(c.asOf);
  const exits = values(c, "exit_type");
  return values(c, "termination_date").flatMap((v, r) => {
    const t = toTime(v);
    const typed = !type || type.test(String(exits[r] ?? ""));
    return t > from && t <= to && typed ? [r] : [];
  });
}

const averageHeadcount = (c: PackContext) => average(monthEnds(c.asOf).map((d) => activeOn(c, d).length));

function turnover(type?: RegExp) {
  return (c: PackContext) => {
    const avg = averageHeadcount(c);
    return avg === null ? null : percent(separations(c, type).length, avg);
  };
}

function tenureYears(c: PackContext): number | null {
  const hired = values(c, "hire_date");
  return average(
    activeOn(c, c.asOf).map((r) => (toTime(c.asOf) - toTime(hired[r] ?? null)) / DAY_MS / 365.25),
  );
}

const positiveOutcome = (c: PackContext): Cell => values(c, "outcome").find((v) => truthy(v)) ?? true;

const TURNOVER = "separations in the 12 months to the as-of date ÷ average headcount × 100";

export const hr: Pack = {
  id: "hr",
  label: "HR",
  rowType: "entity list → derived monthly headcount snapshot and exits",
  roles: [
    role("employee", "Employee ID", /employee_?(id|no|number)|emp_?id|staff_?id|person_?id/i, {
      required: true,
    }),
    role("department", "Department", /department|dept|team|division/i),
    role("gender", "Gender", /gender|^sex$/i),
    role("hire_date", "Hire date", /hire|start_date|joined|join_date/i, { type: "date", required: true }),
    role("termination_date", "Termination date", /termination|leav|exit_date|end_date/i, { type: "date" }),
    role("exit_type", "Exit type", /exit_type|leaving_reason|termination_type|separation_type/i),
    role("manager", "Manager", /manager|reports_to|supervisor/i),
    role("hourly_pay", "Hourly pay", /hourly/i, { type: "number" }),
    role("bonus", "Bonus", /bonus/i, { type: "number" }),
    role("outcome", "Selection outcome", /promot|selected|hired_flag|offer/i),
  ],
  checks: [
    {
      title: "Duplicate employee IDs",
      tool: "key_uniqueness",
      needs: ["employee"],
      args: (c) => ({ table: c.table.id, columns: [c.map.employee] }),
    },
    ruleCheck("Left before joining", ["hire_date", "termination_date"], (m) => ({
      kind: "compare",
      left: m.termination_date,
      op: ">=",
      right: m.hire_date,
    })),
    {
      title: "Reporting loops",
      tool: "cycle_detection",
      needs: ["employee", "manager"],
      args: (c) => ({ table: c.table.id, id: c.map.employee, parent: c.map.manager }),
    },
    {
      title: "Selection-rate impact ratio (four-fifths screening)",
      tool: "impact_ratio",
      needs: ["gender", "outcome"],
      args: (c) => ({
        table: c.table.id,
        group: c.map.gender,
        outcome: c.map.outcome,
        positive: positiveOutcome(c),
      }),
    },
    {
      title: "UK gender pay gap",
      tool: "pay_gap",
      needs: ["gender", "hourly_pay"],
      args: (c) => ({
        table: c.table.id,
        gender: c.map.gender,
        hourlyPay: c.map.hourly_pay,
        ...(c.map.bonus ? { bonus: c.map.bonus } : {}),
      }),
    },
  ],
  metrics: [
    {
      id: "headcount",
      label: "Headcount",
      formula: "people hired on or before the as-of date and not yet gone",
      needs: [],
      compute: (c) => activeOn(c, c.asOf).length,
    },
    {
      id: "average_headcount",
      label: "Average headcount",
      formula: "mean headcount at the 12 month-ends to the as-of date",
      needs: [],
      compute: averageHeadcount,
    },
    {
      id: "separations",
      label: "Separations",
      formula: "people who left in the 12 months to the as-of date",
      needs: ["termination_date"],
      compute: (c) => separations(c).length,
    },
    {
      id: "turnover_pct",
      label: "Turnover",
      formula: TURNOVER,
      needs: ["termination_date"],
      compute: turnover(),
    },
    {
      id: "voluntary_turnover_pct",
      label: "Voluntary turnover",
      formula: `voluntary ${TURNOVER}`,
      needs: ["termination_date", "exit_type"],
      compute: turnover(VOLUNTARY),
    },
    {
      id: "involuntary_turnover_pct",
      label: "Involuntary turnover",
      formula: `involuntary ${TURNOVER}`,
      needs: ["termination_date", "exit_type"],
      compute: turnover(INVOLUNTARY),
    },
    {
      id: "tenure_years",
      label: "Average tenure",
      formula: "mean years from hire to the as-of date, current staff",
      needs: [],
      compute: tenureYears,
    },
  ],
  questions: [
    "What is our headcount by department?",
    "What was turnover over the last 12 months?",
    "How much voluntary vs involuntary turnover did we have?",
    "What is our gender pay gap?",
    "What is average tenure by department?",
  ],
};
