import "server-only";
import { RefusedError } from "@/lib/errors";
import { log } from "@/lib/log";
import type { Cell, Dataset } from "@/engine/dataset/types";
import { ground } from "@/engine/grounding/grounding";
import { SchemaFailure, type Caller } from "../ai/provider";
import { ask } from "../agents/agent";
import { answerWriter } from "../agents/answer-writer";
import { sqlKey, type SqlKeyInput } from "../agents/sql-key";
import { screenQuestion } from "../guards/question";
import { runSql, type SqlResult } from "../sql/sandbox";
import { rulesForSql, type AuditRule } from "./ask-rules";

/**
 * The Ask flow (spec §5.3, owner 2026-11-30): one AI key writes one SELECT, or says the question needs
 * information that is not in the file. Code runs the query on every row; a failing query goes back to the
 * same key once with its error. The answer writer words the result with placeholders code fills.
 */
export type Verdict = "answered" | "outside_file" | "not_answered";

export interface AnswerTable {
  columns: string[];
  rows: Record<string, Cell>[];
}

export interface Answer {
  question: string;
  verdict: Verdict;
  text: string;
  /** The query's rows, at most the display cap. */
  result: AnswerTable | null;
  /** The SELECT code ran. */
  sql?: string;
  /** Every row the query returned (the table shows at most the display cap). */
  totalRows?: number;
  /** Why the question was outside the file or not answered. */
  reason?: string;
  /** Queries the key wrote: 1, or 2 when the first one failed and was fixed or failed again. */
  attempts?: number;
}

export interface AskInput {
  question: string;
  dataset: Dataset;
  /** Every column of the file with its type and masked samples. */
  tables: SqlKeyInput["tables"];
  card: string;
  /** The column roles stored with the file's audit (role → column id). */
  roles: Record<string, string>;
  /** The pack's checks that ran on this file, so audit-rule questions follow the rule's definition. */
  rules?: AuditRule[];
}

/** Model text shown as written (code fills no placeholders in it): any `{{…}}` a model slipped in is removed. */
export function plain(text: string): string {
  return text
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\s+([:.,;])/g, "$1")
    .replace(/:\s*([.,;]|$)/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

type Step =
  | { kind: "outside"; reason: string }
  | { kind: "ran"; sql: string; result: SqlResult }
  | { kind: "failed"; sql: string; error: string };

const NO_REPLY = "the AI gave no usable query";

/** One turn of the key: its reply, and the query run by code when it wrote one. */
async function attempt(
  call: Caller,
  input: AskInput,
  question: string,
  failed?: { sql: string; error: string },
): Promise<Step> {
  const reply = await ask(call, sqlKey, {
    question,
    tables: input.tables,
    card: input.card,
    roles: input.roles,
    rules: rulesForSql(input.rules),
    ...(failed ? { failed } : {}),
  }).catch((error: unknown) => (error instanceof SchemaFailure ? null : Promise.reject(error)));
  if (!reply) return { kind: "failed", sql: "", error: NO_REPLY };
  if ("outside" in reply.output) return { kind: "outside", reason: plain(reply.output.reason) };
  const { sql } = reply.output;
  return runSql(input.dataset, sql).then(
    (result): Step => ({ kind: "ran", sql, result }),
    (error: unknown) =>
      error instanceof RefusedError
        ? { kind: "failed", sql, error: error.message }
        : Promise.reject(error instanceof Error ? error : new Error(String(error))),
  );
}

function placeholders(answer: Answer) {
  const values: Record<string, number | string | null> = { "count.rows": answer.totalRows ?? 0 };
  const meanings = [{ key: "count.rows", meaning: "number of rows the query returned" }];
  answer.result?.rows.slice(0, 5).forEach((row, i) =>
    Object.entries(row).forEach(([col, v]) => {
      values[`r${i + 1}.${col}`] = typeof v === "boolean" ? String(v) : v;
      meanings.push({ key: `r${i + 1}.${col}`, meaning: `${col} in result row ${i + 1}` });
    }),
  );
  return { values, meanings };
}

export const FIXED_LINE = "Here is the result of the query on your data.";
const WITHHELD =
  "Here is the result of the query on your data; the written summary was withheld because it held a number that is not in the result.";

/** The writer's sentence with code's numbers, or a fixed line when the writer fails or invents a number. */
async function write(call: Caller, answer: Answer): Promise<string> {
  const { values, meanings } = placeholders(answer);
  try {
    const { output } = await ask(call, answerWriter, {
      question: answer.question,
      placeholders: meanings,
      sql: answer.sql ?? "",
    });
    const grounded = ground(output.text, values, [answer.question, ...(answer.result?.columns ?? [])]);
    return grounded.ok && grounded.text.trim() ? grounded.text : WITHHELD;
  } catch (error) {
    log("warn", "ask.writer_failed", { reason: error instanceof Error ? error.name : "unknown" });
    return FIXED_LINE;
  }
}

async function finish(call: Caller, question: string, step: Step, attempts: number): Promise<Answer> {
  if (step.kind === "outside")
    return {
      question,
      verdict: "outside_file",
      text: `That isn't in this file: ${step.reason}`,
      result: null,
      reason: step.reason,
      attempts,
    };
  if (step.kind === "failed")
    return {
      question,
      verdict: "not_answered",
      text: `This question couldn't be answered from the file: ${step.error.replace(/\.$/, "")}.`,
      result: null,
      ...(step.sql ? { sql: step.sql } : {}),
      reason: step.error,
      attempts,
    };
  const { rows, total } = step.result;
  const answer: Answer = {
    question,
    verdict: "answered",
    text: "",
    result: { columns: Object.keys(rows[0] ?? {}), rows },
    sql: step.sql,
    totalRows: total,
    attempts,
  };
  return { ...answer, text: await write(call, answer) };
}

export async function askPipeline(call: Caller, input: AskInput): Promise<Answer> {
  const question = screenQuestion(input.question, "ask");
  const first = await attempt(call, input, question);
  if (first.kind !== "failed") return finish(call, question, first, 1);
  const second = await attempt(call, input, question, { sql: first.sql, error: first.error });
  return finish(call, question, second, 2);
}
