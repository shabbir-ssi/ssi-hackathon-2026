import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/** Key 2: writes one SQLite SELECT for the question, without seeing key 1's plan. A sandbox runs it. */
export const sqlQuerySchema = z.strictObject({ sql: z.string().min(8).max(2000) });
export type SqlQuery = z.infer<typeof sqlQuerySchema>;

export interface SqlKeyInput {
  question: string;
  /** CREATE TABLE statements for the in-memory copy (column ids as identifiers). */
  schema: string;
  linked: { word: string; kind: string; target: string }[];
  /** The file's audit rules, each defined in words over its columns, with the columns a listed record shows. */
  rules: { title: string; definition: string; columns: string[] }[];
}

export const sqlKey = defineAgent<SqlKeyInput, SqlQuery>({
  role: "sql_key",
  schema: sqlQuerySchema,
  system: system(
    "Write exactly one SQLite SELECT statement that answers the question from the given tables. No WITH RECURSIVE, no PRAGMA, no ATTACH, no writes. Return at most 50 rows. Name result columns clearly (snake_case). Use the exact values from linked_values in WHERE clauses. For rankings ORDER BY the measure and LIMIT. Dates are ISO text (YYYY-MM-DD); use substr(date, 1, 7) for months. When the question asks which records an audit rule flags (in the rule's words, such as \"posted by an unusual user\"), follow that rule's definition exactly and SELECT DISTINCT its columns, in that order.",
  ),
  prompt: ({ question, schema, linked, rules }) =>
    [
      data("tables", schema),
      data("audit_rules", rules),
      data("linked_values", linked),
      data("question", question),
    ].join("\n"),
});
