import { role, ruleCheck, WEEKDAYS } from "../common";
import { isNumber, percent, rowsWhere, sumAt, total, truthy, values } from "../measures";
import type { PackContext, Pack } from "../types";

/** Projects and timesheets: one row per time entry. */

const allRows = (c: PackContext) => Array.from({ length: c.table.rows }, (_, r) => r);

/** Billable hours: a numeric billable-hours column, or the hours of rows flagged billable. */
function billableHours(c: PackContext): number {
  const flags = values(c, "billable");
  if (flags.some(isNumber)) return total(c, "billable");
  return sumAt(c, "hours", rowsWhere(c, "billable", truthy));
}

/** Standard value of the work: hours × standard rate, row by row. */
function standardValue(c: PackContext): number {
  const hours = values(c, "hours");
  const rates = values(c, "rate");
  return allRows(c).reduce((acc, r) => {
    const h = hours[r] ?? null;
    const rate = rates[r] ?? null;
    return acc + (isNumber(h) && isNumber(rate) ? h * rate : 0);
  }, 0);
}

/** Person-days whose hours add up to more than `limit`: an aggregate count, so no one is named. */
export function personDaysOver(c: PackContext, limit: number): number {
  const people = values(c, "person");
  const dates = values(c, "work_date");
  const hours = values(c, "hours");
  const totals = new Map<string, number>();
  allRows(c).forEach((r) => {
    const h = hours[r] ?? null;
    if (!isNumber(h)) return;
    const key = `${String(people[r])}\u0000${String(dates[r])}`;
    totals.set(key, (totals.get(key) ?? 0) + h);
  });
  return [...totals.values()].filter((t) => t > limit).length;
}

/** Hours on rows whose work date falls outside Monday–Friday (UTC day of the ISO date). */
export function weekendHours(c: PackContext): number {
  const dates = values(c, "work_date");
  const weekend = allRows(c).filter((r) => {
    const day = new Date(`${String(dates[r]).slice(0, 10)}T00:00:00Z`).getUTCDay();
    return Number.isInteger(day) && !WEEKDAYS.includes(day);
  });
  return sumAt(c, "hours", weekend);
}

export const projects: Pack = {
  id: "projects",
  label: "Projects & timesheets",
  rowType: "transaction",
  roles: [
    role("person", "Person", /employee|person|consultant|resource|staff/i, { required: true }),
    role("project", "Project", /project|job|engagement/i, { required: true }),
    role("work_date", "Work date", /work_date|^date$|entry_date|day/i, { type: "date", required: true }),
    role("hours", "Hours", /^hours$|hours_worked|time_spent|^hrs$/i, { type: "number", required: true }),
    role("billable", "Billable", /billable/i),
    role("available", "Available hours", /available|capacity/i, { type: "number" }),
    role("rate", "Standard rate", /standard_rate|bill_rate|^rate$/i, { type: "number" }),
    role("billed", "Billed value", /billed|invoiced/i, { type: "number" }),
    role("revenue", "Revenue", /revenue/i, { type: "number" }),
    role("cost", "Cost", /cost/i, { type: "number" }),
    role("approved", "Approved", /approved|approval|status/i),
    role("project_close", "Project close date", /project_close|closed_on|project_end/i, { type: "date" }),
  ],
  checks: [
    ruleCheck("More than 24 hours per person per day", ["person", "work_date", "hours"], (m) => ({
      kind: "group_sum_max",
      group: [m.person, m.work_date],
      column: m.hours,
      max: 24,
    })),
    ruleCheck("Hours on closed projects", ["work_date", "project_close"], (m) => ({
      kind: "compare",
      left: m.work_date,
      op: "<=",
      right: m.project_close,
    })),
    ruleCheck("Weekend entries", ["work_date"], (m) => ({
      kind: "weekday",
      column: m.work_date,
      allowed: WEEKDAYS,
    })),
    ruleCheck("Unapproved entries", ["approved"], (m) => ({
      kind: "value_in",
      column: m.approved,
      allowed: [true, "Yes", "yes", "Approved", "approved", "Y"],
    })),
  ],
  metrics: [
    {
      id: "hours",
      label: "Hours logged",
      formula: "Σ hours",
      needs: ["hours"],
      compute: (c) => total(c, "hours"),
    },
    {
      id: "person_days_over_24h",
      label: "Person-days over 24 hours",
      formula: "count of (person, work date) pairs whose Σ hours > 24",
      needs: ["person", "work_date", "hours"],
      compute: (c) => personDaysOver(c, 24),
    },
    {
      id: "weekend_hours",
      label: "Weekend hours",
      formula: "Σ hours where the work date is a Saturday or Sunday",
      needs: ["work_date", "hours"],
      compute: weekendHours,
    },
    {
      id: "billable_utilization",
      label: "Billable utilization",
      formula: "Σ billable hours ÷ Σ available hours × 100",
      needs: ["billable", "available"],
      compute: (c) => percent(billableHours(c), total(c, "available")),
    },
    {
      id: "realization",
      label: "Realization",
      formula: "billed value ÷ standard value of the work (hours × standard rate) × 100",
      needs: ["billed", "rate"],
      compute: (c) => percent(total(c, "billed"), standardValue(c)),
    },
    {
      id: "margin",
      label: "Margin",
      formula: "(revenue − cost) ÷ revenue × 100",
      needs: ["revenue", "cost"],
      compute: (c) => percent(total(c, "revenue") - total(c, "cost"), total(c, "revenue")),
    },
  ],
  questions: [
    "What is overall billable utilization?",
    "Which projects have the lowest realization?",
    "Who logged more than 24 hours in a day?",
    "How many hours were logged on weekends?",
    "How many hours were logged by project each month?",
  ],
};
