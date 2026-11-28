import "server-only";
import { RefusedError } from "@/lib/errors";
import type { CubeDefinition } from "@/engine/cube/definition";
import type { PlanOutcome, ResultTable, TrendResult } from "@/engine/cube/plan";
import type { Dataset, Table } from "@/engine/dataset/types";
import { ground } from "@/engine/grounding/grounding";
import { linkQuestion, type Link } from "@/engine/linker/linker";
import { compareResults } from "@/engine/verify/compare";
import type { MetricResult } from "@/packs/run";
import { SchemaFailure, type Caller } from "../ai/provider";
import { ask } from "../agents/agent";
import { answerWriter } from "../agents/answer-writer";
import { arbiter } from "../agents/arbiter";
import { planKey, type MetricPlan } from "../agents/plan-key";
import { questionGuard } from "../agents/question-guard";
import { sqlKey } from "../agents/sql-key";
import { screenQuestion } from "../guards/question";
import { routeQuestion } from "../system1/jobs";
import type { System1 } from "../system1/judge";
import type { S1Judgement } from "../system1/types";
import { runSql, schemaOf, type SqlResult } from "../sql/sandbox";
import { rulesForPlan, rulesForSql, runPlan, type AuditRule } from "./ask-rules";

/** The Ask flow (spec §5.3): two independent keys, compared by code, an arbiter only on disagreement. */
export interface Answer {
  question: string;
  verifiedBy: "two_keys" | "one_path" | "refused" | "not_answerable";
  text: string;
  interpretation: Record<string, string>;
  result: ResultTable | null;
  formula?: string;
  rowsUsed?: number;
  trend?: TrendResult;
  clarify?: { question: string; choices: string[] };
  missing?: string[];
  keys?: { plan: MetricPlan; sql?: string; agree: boolean; detail: string };
  reason?: string;
  /** For a one-path answer: which key it came from (key 1, the metric plan, or key 2, the SQL query). */
  path?: "plan" | "sql";
  /** System 1's router judgement (§5.10.4): "go" sent the question straight to the two keys. */
  route?: S1Judgement[];
}

export interface AskInput {
  question: string;
  dataset: Dataset;
  table: Table;
  def?: CubeDefinition;
  metrics: MetricResult[];
  /** True for packs whose results must hide small groups (HR): SQL-only answers are not shown there. */
  privacy: boolean;
  /** The pack's checks that ran on this file, which audit-rule questions are answered by. */
  rules?: AuditRule[];
}

const done = (
  question: string,
  partial: Omit<Answer, "question" | "interpretation" | "result"> & Partial<Answer>,
): Answer => ({
  question,
  interpretation: {},
  result: null,
  ...partial,
});

const catalogue = (input: AskInput) => ({
  packMetrics: input.metrics.map((m) => ({ id: m.id, label: m.label, formula: m.formula })),
  measures: input.def?.measures.map((m) => m.name) ?? [],
  metrics: input.def?.metrics.map((m) => m.name) ?? [],
  dimensions: input.def?.dimensions.map((d) => d.name) ?? [],
  rules: rulesForPlan(input.rules),
});

const toResult = (sql: SqlResult): ResultTable => ({
  columns: Object.keys(sql.rows[0] ?? {}),
  rows: sql.rows,
  suppressed: 0,
});

/** An agent whose replies never matched its schema, even after retries, counts as failed (null), not a crash. */
const orNull = <T>(work: Promise<T>) =>
  work.catch((error: unknown) => (error instanceof SchemaFailure ? null : Promise.reject(error)));

async function guard(call: Caller, input: AskInput, question: string): Promise<Answer | null> {
  const columns = input.table.columns
    .filter((c) => !c.specialCategory)
    .map((c) => `${c.id} (${c.physical})`)
    .join(", ");
  const checked = await orNull(
    ask(call, questionGuard, { question, columns, metrics: input.metrics.map((m) => m.label) }),
  );
  if (!checked) {
    return done(question, {
      verifiedBy: "not_answerable",
      text: "This question couldn't be checked, so it wasn't run. Try asking it more simply.",
      reason: "the question guard gave no usable decision",
    });
  }
  const { output } = checked;
  if (output.decision === "refuse") {
    const alternative = output.alternative ? plain(output.alternative) : "";
    return done(question, {
      verifiedBy: "refused",
      text: alternative
        ? `This can't be answered as asked. Try instead: ${alternative}`
        : "This question can't be answered.",
      reason: plain(output.reason),
    });
  }
  if (output.decision === "clarify" && output.clarify) {
    const clarify = { question: plain(output.clarify.question), choices: output.clarify.choices.map(plain) };
    return done(question, {
      verifiedBy: "not_answerable",
      text: clarify.question,
      clarify,
      reason: plain(output.reason),
    });
  }
  return null;
}

/**
 * Guard text is shown as written (code fills no placeholders in it), so any `{{…}}` a model slipped in is
 * removed rather than shown raw.
 */
export function plain(text: string): string {
  return text
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\s+([:.,;])/g, "$1")
    .replace(/:\s*([.,;]|$)/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const NO_PLAN: MetricPlan = {
  kind: "none",
  target: null,
  groupBy: [],
  filters: [],
  order: null,
  limit: null,
  over: null,
  missing: [],
};

async function runKeys(call: Caller, input: AskInput, question: string, links: Link[]) {
  const linked = links.map((l) => ({ word: l.word, kind: l.kind, target: l.target }));
  const [plan, sql] = await Promise.all([
    orNull(ask(call, planKey, { question, catalogue: catalogue(input), linked })),
    orNull(
      ask(call, sqlKey, {
        question,
        schema: schemaOf(input.dataset),
        linked,
        rules: rulesForSql(input.rules),
      }),
    ),
  ]);
  const planOutcome: PlanOutcome = plan
    ? runPlan(plan.output, input)
    : { ok: false, reason: "the metric planner could not build a plan", missing: [] };
  const sqlOutcome = sql
    ? await runSql(input.dataset, sql.output.sql).catch((error: unknown) =>
        error instanceof RefusedError ? error : Promise.reject(error),
      )
    : new RefusedError("the SQL key could not write a usable query");
  return {
    plan: plan?.output ?? NO_PLAN,
    planOutcome,
    sql: sql?.output.sql ?? "",
    sqlOutcome,
    bothFailed: !plan && !sql,
  };
}

type Keys = Awaited<ReturnType<typeof runKeys>>;

async function reconcile(
  call: Caller,
  question: string,
  keys: Keys & { planOutcome: Extract<PlanOutcome, { ok: true }>; sqlOutcome: SqlResult },
  detail: string,
): Promise<Answer> {
  const { output } = await ask(call, arbiter, {
    question,
    plan: { description: keys.planOutcome.formula, rows: keys.planOutcome.result.rows.slice(0, 20) },
    sql: { query: keys.sql, rows: keys.sqlOutcome.rows.slice(0, 20) },
  });
  const base = { keys: { plan: keys.plan, sql: keys.sql, agree: false, detail }, reason: output.reason };
  if (output.outcome === "ask_user") {
    return done(question, {
      ...base,
      verifiedBy: "not_answerable",
      text: output.clarify?.question ?? "Which did you mean?",
      ...(output.clarify ? { clarify: output.clarify } : {}),
    });
  }
  if (output.outcome === "plan")
    return done(question, {
      ...base,
      verifiedBy: "one_path",
      path: "plan",
      text: "",
      result: keys.planOutcome.result,
      interpretation: keys.planOutcome.interpretation,
      formula: keys.planOutcome.formula,
      rowsUsed: keys.planOutcome.rowsUsed,
    });
  return done(question, {
    ...base,
    verifiedBy: "one_path",
    path: "sql",
    text: "",
    result: toResult(keys.sqlOutcome),
    interpretation: { method: "SQL" },
    formula: keys.sql,
  });
}

async function decide(call: Caller, input: AskInput, question: string, keys: Keys): Promise<Answer> {
  const { planOutcome, sqlOutcome } = keys;
  const sqlOk = !(sqlOutcome instanceof RefusedError);
  if (planOutcome.ok && sqlOk) {
    const comparison = compareResults(planOutcome.result.rows, sqlOutcome.rows);
    if (comparison.agree) {
      return done(question, {
        verifiedBy: "two_keys",
        text: "",
        result: planOutcome.result,
        interpretation: planOutcome.interpretation,
        formula: planOutcome.formula,
        rowsUsed: planOutcome.rowsUsed,
        ...(planOutcome.trend ? { trend: planOutcome.trend } : {}),
        keys: { plan: keys.plan, sql: keys.sql, agree: true, detail: comparison.detail },
      });
    }
    return reconcile(call, question, { ...keys, planOutcome, sqlOutcome }, comparison.detail);
  }
  if (planOutcome.ok) {
    return done(question, {
      verifiedBy: "one_path",
      path: "plan",
      text: "",
      result: planOutcome.result,
      interpretation: planOutcome.interpretation,
      formula: planOutcome.formula,
      rowsUsed: planOutcome.rowsUsed,
      keys: {
        plan: keys.plan,
        sql: keys.sql,
        agree: false,
        detail: `SQL key failed: ${sqlOk ? "" : sqlOutcome.message}`,
      },
    });
  }
  if (sqlOk && !input.privacy) {
    return done(question, {
      verifiedBy: "one_path",
      path: "sql",
      text: "",
      result: toResult(sqlOutcome),
      interpretation: { method: "SQL only: no catalogue metric" },
      formula: keys.sql,
      keys: { plan: keys.plan, sql: keys.sql, agree: false, detail: planOutcome.reason },
    });
  }
  return done(question, {
    verifiedBy: "not_answerable",
    text: `This file can't answer that: ${planOutcome.reason}.`,
    missing: planOutcome.missing,
  });
}

function placeholders(answer: Answer) {
  const values: Record<string, number | string | null> = { "count.rows": answer.result?.rows.length ?? 0 };
  const meanings: { key: string; meaning: string }[] = [
    { key: "count.rows", meaning: "number of result rows" },
  ];
  answer.result?.rows.slice(0, 5).forEach((row, i) =>
    Object.entries(row).forEach(([col, v]) => {
      values[`r${i + 1}.${col}`] = typeof v === "boolean" ? String(v) : v;
      meanings.push({ key: `r${i + 1}.${col}`, meaning: `${col} in result row ${i + 1}` });
    }),
  );
  if (answer.trend) {
    values["trend.direction"] = answer.trend.direction;
    meanings.push({ key: "trend.direction", meaning: "trend direction (up, down or none)" });
  }
  return { values, meanings };
}

async function write(call: Caller, answer: Answer): Promise<Answer> {
  if (answer.verifiedBy === "refused" || answer.verifiedBy === "not_answerable" || !answer.result)
    return answer;
  const { values, meanings } = placeholders(answer);
  const { output } = await ask(call, answerWriter, {
    question: answer.question,
    placeholders: meanings,
    interpretation: answer.interpretation,
  });
  const labels = [answer.question, ...(answer.result.columns ?? [])];
  const grounded = ground(output.text, values, labels);
  return {
    ...answer,
    text: grounded.ok
      ? grounded.text
      : "Here is the verified result; the written summary was withheld because it contained an untraced number.",
  };
}

/**
 * Ask step 4 (spec §5.3, AC-45): System 1's router, after code's screen and the value linker. Only a "go" in the
 * act band skips the question guard; "no go", an unsure answer or no answer goes to the guard, which writes the
 * reply. System 1 never refuses on its own. Without a System 1 (tests and evals) the guard screens every question.
 */
async function route(s1: System1 | undefined, input: AskInput, question: string) {
  if (!s1) return { go: false, judgements: undefined };
  const columns = input.table.columns.filter((c) => !c.specialCategory).map((c) => c.header);
  const judgements = await routeQuestion(s1, question, {
    columns,
    metrics: input.metrics.map((m) => m.label),
    checks: (input.rules ?? []).map((r) => r.title),
  });
  const go = judgements.some((j) => j.band === "act" && j.answer === "go");
  const marked = go ? judgements : judgements.map((j) => ({ ...j, resolvedBy: "question_guard" as const }));
  return { go, judgements: marked };
}

export async function askPipeline(call: Caller, input: AskInput, s1?: System1): Promise<Answer> {
  const question = screenQuestion(input.question, "ask");
  const linked = linkQuestion(question, input.table, input.metrics);
  if (linked.people > 0) {
    return done(question, {
      verifiedBy: "refused",
      text: "Two-Key Data Auditor doesn't answer questions about one person. Try an aggregate, such as an average by department.",
      reason: "names an individual",
    });
  }
  const routed = await route(s1, input, question);
  const withRoute = (a: Answer): Answer => (routed.judgements ? { ...a, route: routed.judgements } : a);
  const stop = routed.go ? null : await guard(call, input, question);
  if (stop) return withRoute(stop);
  const keys = await runKeys(call, input, question, linked.links);
  if (keys.bothFailed) {
    return withRoute(
      done(question, {
        verifiedBy: "not_answerable",
        text: "This question was too complex to answer reliably. Try a narrower one: one measure, grouped by one thing, such as total hours by project.",
        reason: "neither key produced a usable reply",
      }),
    );
  }
  return withRoute(await write(call, await decide(call, input, question, keys)));
}
