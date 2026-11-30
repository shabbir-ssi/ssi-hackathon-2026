import "server-only";
import { z } from "zod";
import { askSystem, data, defineAgent } from "./agent";

/**
 * The Ask key (spec §5.3): the one AI agent in Ask. It writes one SQLite SELECT that answers the question from
 * the file, or says the question needs information that is not in the file. Code runs the query on every row.
 */
export const sqlQuerySchema = z.union([
  z.strictObject({ sql: z.string().min(8).max(4000) }),
  z.strictObject({ outside: z.literal(true), reason: z.string().min(1).max(300) }),
]);
export type SqlQuery = z.infer<typeof sqlQuerySchema>;

/** One column as the Ask key sees it: id (the SQL identifier), header, SQLite type and masked samples. */
export interface AskColumn {
  name: string;
  header: string;
  type: string;
  samples: string[];
}

export interface SqlKeyInput {
  question: string;
  tables: { table: string; rows: number; columns: AskColumn[] }[];
  /** The data card: the profile summary every agent sees. */
  card: string;
  /** The column roles stored with the file's audit (role → column id). */
  roles: Record<string, string>;
  /** The file's audit rules, each defined in words over its columns, with the columns a listed record shows. */
  rules: { title: string; definition: string; columns: string[] }[];
  /** The query that failed and the error it gave, for the one fix attempt. */
  failed?: { sql: string; error: string };
}

export const sqlKey = defineAgent<SqlKeyInput, SqlQuery>({
  role: "sql_key",
  schema: sqlQuerySchema,
  system: askSystem(
    [
      'Answer the question with exactly one SQLite SELECT statement over the given tables, returned as {"sql": "..."}. It runs on every row of the file.',
      '- If the question needs information that is not in the file (a share price, a company\'s CEO, the weather, general knowledge, advice), return {"outside": true, "reason": "..."} with a short plain reason saying what is missing.',
      "- Answer anything the file can answer: totals, rankings, trends, comparisons, row listings (SELECT the rows, with ORDER BY and LIMIT when the question gives a number), and questions about a named person, customer or record.",
      "- Quote identifiers with double quotes and use the column names exactly as given. Name result columns clearly (snake_case). Dates are ISO text (YYYY-MM-DD); use substr(date, 1, 7) for months. Match text values case-insensitively (LOWER(...) = LOWER('...')) when the question's spelling may differ from the data.",
      "- When the question asks which records an audit rule flags (in the rule's words, such as \"posted by an unusual user\"), follow that rule's definition exactly and SELECT DISTINCT its columns, in that order.",
      "- No WITH RECURSIVE, no PRAGMA, no ATTACH, no writes: only one SELECT (WITH … SELECT is fine).",
      "- When failed_query is given, that query did not run; return a corrected query that avoids its error.",
    ].join("\n"),
  ),
  prompt: ({ question, tables, card, roles, rules, failed }) =>
    [
      data("tables", tables),
      data("data_card", card),
      data("column_roles", roles),
      data("audit_rules", rules),
      ...(failed ? [data("failed_query", failed)] : []),
      data("question", question),
    ].join("\n"),
});
