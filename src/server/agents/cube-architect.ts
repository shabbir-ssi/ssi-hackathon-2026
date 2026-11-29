import "server-only";
import { z } from "zod";
import { cubeDefinitionShape } from "@/engine/cube/definition";
import type { Redo } from "@/engine/cube/design-loop";
import { data, defineAgent, system } from "./agent";

/**
 * Designs a file's cube set: several Kimball cubes, each on its own subject or grain, in one call. Code validates
 * and builds each one; the cubes it rejects come back once, with code's reasons, for a redo.
 */
export interface ArchitectInput {
  card: string;
  table: string;
  pack: { id: string; rowType: string; roles: Record<string, string>; metrics: string[] };
  /** System 1's column readings: what each column measures and its pack role, where it was sure. */
  readings: { column: string; measures?: string; packRole?: string }[];
  /** Column sets code tested as unique on this table (rows identical in every column aside), best first. */
  grains: string[][];
  /** Date columns code found: each cube on one gets a time hierarchy. */
  dates: string[];
  /** Usable columns with more than 20 distinct values: dimensions on them need a topN. */
  highCardinality: string[];
  /** Cubes code rejected, with its reasons; empty on the first design. */
  redo: readonly Redo[];
}

export const cubeProposalShape = cubeDefinitionShape.extend({
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,62}$/, "letters, digits and _ only"),
  subject: z.string().min(1).max(120),
});

export const cubeSetShape = z.strictObject({ cubes: z.array(cubeProposalShape).min(1).max(8) });
export type CubeSetReply = z.infer<typeof cubeSetShape>;

export const cubeArchitect = defineAgent<ArchitectInput, CubeSetReply>({
  role: "cube_architect",
  schema: cubeSetShape,
  system:
    system(`Design a data cube set for the named table, following Kimball dimensional modelling: several cubes, each on its own subject or grain, so that every kind of question about the file has a cube that fits.
- cubes: 3 to 6, fewer for a narrow file. Each covers a different subject. Sales lines: by product and category; by customer; by time; by region or sales rep; one order-level cube rolled up from the lines. HR: headcount and outcome by department, grade, location and gender; pay by grade. Ledger: by account; by user; by period.
- name: a short snake_case id, unique in the set (sales_by_product). subject: a few plain words on what it covers, no numbers.
- grain: the comma-separated column ids that identify exactly one row. Pick one of unique_grains: code has tested each of them. Only when unique_grains is empty, choose the columns yourself.
- rollup: for a cube one level up from the file's rows, set {"by": "<column>"} (the order id on an order-lines file) and set grain to that same column. Its dimensions must hold one value per group (customer, order date); numeric measure columns are summed per group, other measure columns are counted, and a column line_count holds the file rows in each group.
- factType: transaction, periodic_snapshot (balances or headcount at points in time), accumulating_snapshot (one row per process with stage dates) or entity (one row per thing).
- dimensions: at most 6 per cube; never masked columns (people's names, emails) or special-category columns. Customer, account and product names are business dimensions: use them. A dimension on one of date_columns gets a timeGrain (day, week, month, quarter or year; month is usual); code adds the coarser levels and their groupings. A dimension on one of high_cardinality gets a topN of 10 to 20; the rest fold into "Other".
- measures: amounts and quantities are sum, additive; row counts are count of the grain column, additive; distinct customers, orders or employees are count_distinct, non_additive. Balance, stock and headcount columns of a snapshot (the same entity once per period) are semi_additive with semiAdditiveRollup period_end; on a list with one row per employee, headcount is count of the id column, additive. Rates, prices and percentages are non_additive (avg, median, min or max).
- metrics: averages and ratios rebuilt from measure names, e.g. average order value "revenue / orders" with parts ["revenue","orders"], win rate "won / (won + lost)".
- groupingSets: always include [] for the grand total; each dimension alone and the useful pairs (product with month); at most 8 sets, at most 3 names each.
- privacy: set { "minGroupSize": 5 } on every cube about people (HR).
The column readings say what each column measures and which field of the domain it is, where System 1 was sure; use them as hints. Use only column ids that appear in the data card for this table.
If redo lists cubes code rejected, return corrected versions of only those cubes, with the same names, fixing every problem listed for each.`),
  prompt: ({ card, table, pack, readings, grains, dates, highCardinality, redo }) =>
    [
      data("table", table),
      data(
        "unique_grains",
        grains.map((g) => g.join(", ")),
      ),
      data("date_columns", dates),
      data("high_cardinality", highCardinality),
      data("pack", pack),
      data("column_readings", readings),
      data("redo", redo.length ? redo : "none"),
      data("data_card", card),
    ].join("\n"),
});
