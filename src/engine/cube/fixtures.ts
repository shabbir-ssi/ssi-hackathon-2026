import { buildTable } from "../dataset/build-table";
import type { Cell, Table } from "../dataset/types";
import type { CubeDefinition } from "./definition";

/** Small, hand-checkable tables shared by the cube tests. */
export function table(id: string, headers: string[], rows: Cell[][]): Table {
  return buildTable({ id, origin: `${id}.csv`, headers, rows, locator: { kind: "line", headerLine: 1 } });
}

/** Monthly headcount snapshot: Jan 15, Feb 18, Mar 18 in total; Sales ends the quarter at 11, Ops at 7. */
export const headcount = table(
  "headcount",
  ["month", "dept", "headcount"],
  [
    ["2026-01-31", "Sales", 10],
    ["2026-01-31", "Ops", 5],
    ["2026-02-28", "Sales", 12],
    ["2026-02-28", "Ops", 6],
    ["2026-03-31", "Sales", 11],
    ["2026-03-31", "Ops", 7],
  ],
);

export const headcountCube: CubeDefinition = {
  table: "headcount",
  grain: "month, dept",
  factType: "periodic_snapshot",
  dimensions: [
    { name: "month", column: "month" },
    { name: "dept", column: "dept" },
  ],
  measures: [
    {
      name: "headcount",
      column: "headcount",
      agg: "sum",
      additivity: "semi_additive",
      semiAdditiveRollup: "period_end",
    },
  ],
  metrics: [],
  groupingSets: [[], ["month"], ["dept"], ["month", "dept"]],
};
