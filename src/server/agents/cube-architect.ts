import "server-only";
import { cubeDefinitionShape, type CubeDefinition } from "@/engine/cube/definition";
import { data, defineAgent, system } from "./agent";

/** Designs one table's cube (Kimball grain, facts and dimensions). Code validates it and returns problems as feedback. */
export interface ArchitectInput {
  card: string;
  table: string;
  pack: { id: string; rowType: string; roles: Record<string, string>; metrics: string[] };
  /** System 1's column readings: what each column measures and its pack role, where it was sure. */
  readings: { column: string; measures?: string; packRole?: string }[];
  /** Column sets code tested as unique on this table (rows identical in every column aside), best first. */
  grains: string[][];
  /** Problems code found in the previous design; empty on the first attempt. */
  feedback: readonly string[];
}

export const cubeArchitect = defineAgent<ArchitectInput, CubeDefinition>({
  role: "cube_architect",
  schema: cubeDefinitionShape,
  system: system(`Design a data cube for the named table, following Kimball dimensional modelling.
- grain: the comma-separated column ids that identify exactly one row. Pick one of unique_grains: code has tested each of them on this table. Only when unique_grains is empty, choose the columns yourself.
- factType: transaction, periodic_snapshot (balances or headcount at points in time), accumulating_snapshot (one row per process with stage dates) or entity (one row per thing).
- dimensions: columns to group by (categories, dates, people's departments) – at most 6, never masked columns (people's names, emails) or special-category columns. Customer, account and product names are business dimensions: use them.
- measures: numeric columns with agg and additivity. Balances, headcount and stock levels are semi_additive with semiAdditiveRollup period_end. Rates, prices, percentages and averages are non_additive. Counts and amounts are additive.
- metrics: ratios rebuilt from measure names, e.g. formula "won / (won + lost)" with parts ["won","lost"].
- groupingSets: lists of dimension names, always including [] for the grand total; at most 8 sets, at most 3 names each.
- privacy: set { "minGroupSize": 5 } for HR data.
The column readings say what each column measures and which field of the domain it is, where System 1 was sure; use them as hints. Use only column ids that appear in the data card for this table. If feedback is given, fix every problem it lists.`),
  prompt: ({ card, table, pack, readings, grains, feedback }) =>
    [
      data("table", table),
      data(
        "unique_grains",
        grains.map((g) => g.join(", ")),
      ),
      data("pack", pack),
      data("column_readings", readings),
      data("feedback", feedback.length ? feedback : "none"),
      data("data_card", card),
    ].join("\n"),
});
