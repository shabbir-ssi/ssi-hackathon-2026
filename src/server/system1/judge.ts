import "server-only";
import { BudgetError } from "@/lib/errors";
import { log } from "@/lib/log";
import { ask } from "../agents/agent";
import { typedJudge } from "../agents/typed-judge";
import type { Caller } from "../ai/provider";
import type { RunBudget } from "../budget/run-budget";
import { conform } from "./answers";
import { JOB_OF, readings, type Reading, type RequestKind } from "./bands";
import { askJev, type JevConfig } from "./client";
import { system1Config, type S1Config } from "./config";
import { fallbackRow, judgedRow, type JevAttempt, type S1Sink } from "./records";
import { estimateTokens, S1Run, type S1Gate } from "./run-state";
import type { Band, S1Answers, S1Item, S1Judgement, S1Request } from "./types";

/**
 * The judge (spec §5.10.1, §5.10.5): Jev first, then the typed judge on the same request. For each reading,
 * Jev's answer in the act band is used; in the review band, or with no answer, the typed judge's answer goes
 * through the same band function, and if that is still unsure or fails the schema the reading is `hand_off`.
 * The items of a stage that need the typed judge go in at most four Claude calls side by side (one for a small
 * stage, more only to stay under the per-call token limit). Only the run's spending cap stops a stage; every
 * other failure costs an answer.
 */
export interface System1Options {
  /** The run's Claude caller (budget hold, gateway limiter, `onCall` step records). */
  call: Caller;
  budget: RunBudget;
  /** The global System 1 stop (`dbGate(database)` in a run). */
  gate: S1Gate;
  sink?: S1Sink;
  /** Defaults to the `system1` env group. */
  config?: S1Config;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
}

export interface System1 {
  options: System1Options;
  config: S1Config;
  run: S1Run;
}

export function createSystem1(options: System1Options): System1 {
  return { options, config: options.config ?? system1Config(), run: new S1Run(options.budget, options.gate) };
}

interface JevOutcome {
  answers: S1Answers | null;
  attempt: JevAttempt;
}

interface ClaudeOutcome {
  answers: S1Answers | null;
  model: string;
  ms: number;
}

/** Stage-wide state: one 429 after its wait sends the rest of the stage to the typed judge (§5.7). */
interface Stage {
  rateLimited: boolean;
}

const skipped = (trigger: JevAttempt["trigger"]): JevOutcome => ({
  answers: null,
  attempt: { model: null, tokensIn: 0, costUsd: 0, ms: 0, trigger, error: null },
});

function askJevOnce(s1: System1, item: S1Item, stage: Stage): Promise<JevOutcome> {
  if (s1.config.disabled) return Promise.resolve(skipped(s1.config.disabled));
  return s1.run.limiter.run(() => askJevInSlot(s1, item, stage));
}

/** One Jev request inside a run slot (≤ 8 at once), so a queued item re-checks the caps and the stage's 429. */
async function askJevInSlot(s1: System1, item: S1Item, stage: Stage): Promise<JevOutcome> {
  const { config, run, options } = s1;
  if (stage.rateLimited) return skipped("rate_limited");
  const estimate = estimateTokens({ state: item.request.state, questions: item.request.questions });
  const blocked = await run.admit(estimate);
  if (blocked) return skipped(blocked);
  const jevConfig: JevConfig = {
    apiKey: config.apiKey ?? "",
    model: config.model,
    fetch: options.fetch,
    wait: options.wait,
  };
  const result = await askJev(jevConfig, item.request);
  const costUsd = await run.settle(estimate, result.inputTokens);
  const base = { model: config.model, tokensIn: result.inputTokens, costUsd, ms: result.ms };
  if (result.ok) return { answers: result.answers, attempt: { ...base, trigger: null, error: null } };
  run.fail();
  if (result.trigger === "rate_limited") stage.rateLimited = true;
  return { answers: null, attempt: { ...base, trigger: result.trigger, error: result.error } };
}

/** Typed-judge batches stay well under the 20,000-token limit per Claude call. */
const BATCH_CHARS = 36_000;
/** A stage's typed-judge calls run side by side, up to the gateway's 4 calls at once per run (§5.7). */
const PARALLEL = 4;
/** Two items share a call at least, so a small stage stays one call. */
const MIN_PER_CALL = 2;

/**
 * Splits a stage's items into up to four calls of about equal size (spec §9 #72): the reply's length sets a
 * call's time, and one call answering seven columns took about 15 s where four side by side take about 5 s.
 */
function batches(items: S1Item[]): S1Item[][] {
  const calls = Math.max(1, Math.min(PARALLEL, Math.ceil(items.length / MIN_PER_CALL)));
  const perCall = Math.ceil(items.length / calls);
  const out: S1Item[][] = [];
  let size = 0;
  for (const item of items) {
    const chars = JSON.stringify(item.request).length;
    const last = out.at(-1);
    if (!last || last.length >= perCall || size + chars > BATCH_CHARS) {
      out.push([]);
      size = 0;
    }
    out.at(-1)?.push(item);
    size += chars;
  }
  return out;
}

async function askTypedJudge(call: Caller, items: S1Item[]): Promise<Map<string, ClaudeOutcome>> {
  const out = new Map<string, ClaudeOutcome>();
  try {
    const reply = await ask(call, typedJudge, { items });
    const byId = new Map(reply.output.items.map((i) => [i.id, i.answers]));
    for (const item of items) {
      const conformed = conform(item.request, byId.get(item.id));
      out.set(item.id, {
        answers: conformed.ok ? conformed.answers : null,
        model: reply.model,
        ms: reply.ms,
      });
    }
  } catch (error) {
    // The run's cap stops the run; any other failure (schema, timeout, gateway) leaves these items unanswered.
    if (error instanceof BudgetError) throw error;
    log("warn", "system1.typed_judge_failed", {
      items: items.length,
      reason: error instanceof Error ? error.name : "unknown",
    });
  }
  return out;
}

async function typedJudgeAnswers(call: Caller, items: S1Item[]): Promise<Map<string, ClaudeOutcome>> {
  if (items.length === 0) return new Map();
  const maps = await Promise.all(batches(items).map((batch) => askTypedJudge(call, batch)));
  return new Map(maps.flatMap((m) => [...m]));
}

/** Answers with nothing known (every Noul 0.5, every Choice uniform): names a request's readings when nobody answered. */
function neutral(request: S1Request): S1Answers {
  return Object.fromEntries(
    Object.entries(request.questions).map(([id, q]) => {
      if (q.type === "noul") return [id, { type: "noul", noul: 0.5 }];
      const options = Object.keys(q.criteria);
      return [
        id,
        { type: "choice", probabilities: Object.fromEntries(options.map((o) => [o, 1 / options.length])) },
      ];
    }),
  );
}

const needsJudge = (rs: Reading[] | null) =>
  rs === null || rs.some((r) => r.band === "review" && !r.terminal);

interface Pair {
  base: Reading;
  jev?: Reading;
  claude?: Reading;
}

interface Who {
  jevModel: string;
  jevMs: number;
  claude?: ClaudeOutcome;
}

const judgement = (r: Reading, band: Band, source: S1Judgement["source"], who: Who): S1Judgement => ({
  job: r.job,
  subject: r.subject,
  answer: r.answer,
  probability: r.probability,
  band,
  source,
  model: source === "jev" ? who.jevModel : (who.claude?.model ?? "typed_judge"),
  ms: source === "jev" ? who.jevMs : (who.claude?.ms ?? 0),
});

/** The ladder for one reading: Jev in the act band (or a terminal reading) → the typed judge → hand-off. */
function decide({ base, jev, claude }: Pair, who: Who): S1Judgement {
  if (jev && (jev.band === "act" || jev.terminal)) return judgement(jev, jev.band, "jev", who);
  if (!claude)
    return jev
      ? judgement(jev, "hand_off", "jev", who)
      : { ...judgement(base, "hand_off", "claude", who), probability: 0 };
  const band: Band = claude.band === "act" ? "act" : claude.terminal ? "review" : "hand_off";
  const used = judgement(claude, band, "claude", who);
  return jev ? { ...used, also: { source: "jev", probability: jev.probability } } : used;
}

function combine(
  kind: RequestKind,
  item: S1Item,
  jev: JevOutcome,
  claude: ClaudeOutcome | undefined,
): S1Judgement[] {
  const read = (answers: S1Answers | null | undefined) => (answers ? readings(kind, item.id, answers) : []);
  const jevReadings = new Map(read(jev.answers).map((r) => [r.subject, r]));
  const claudeReadings = new Map(read(claude?.answers).map((r) => [r.subject, r]));
  return readings(kind, item.id, neutral(item.request)).map((base) =>
    decide(
      { base, jev: jevReadings.get(base.subject), claude: claudeReadings.get(base.subject) },
      { jevModel: jev.attempt.model ?? "", jevMs: jev.attempt.ms, claude },
    ),
  );
}

async function record(
  s1: System1,
  kind: RequestKind,
  item: S1Item,
  outcome: { jev: JevOutcome; judgements: S1Judgement[]; reviewed: boolean },
) {
  const sink = s1.options.sink;
  if (!sink) return;
  const job = JOB_OF[kind];
  const attempt =
    outcome.reviewed && !outcome.jev.attempt.trigger
      ? { ...outcome.jev.attempt, trigger: "review_band" as const }
      : outcome.jev.attempt;
  if (attempt.trigger) await sink(fallbackRow(job, item.id, attempt));
  await sink(judgedRow(job, item.id, attempt, outcome.judgements));
}

/** Judges one stage's requests of one kind: Jev for each (≤ 8 at once), then the typed judge for the rest. */
export async function judgeStage(s1: System1, kind: RequestKind, items: S1Item[]): Promise<S1Judgement[]> {
  const stage: Stage = { rateLimited: false };
  const jev = await Promise.all(items.map((item) => askJevOnce(s1, item, stage)));
  const needs = items.filter((item, i) =>
    needsJudge(jev[i]?.answers ? readings(kind, item.id, jev[i].answers) : null),
  );
  const claude = await typedJudgeAnswers(s1.options.call, needs);
  const decided = items.map((item, i) => {
    const outcome = jev[i] ?? skipped("jev_error");
    return { item, outcome, judgements: combine(kind, item, outcome, claude.get(item.id)) };
  });
  // The stage's step rows are written together (their event ids are numbered as each write starts): one write
  // after another cost about a third of a second each on the live database, which added up on wide stages.
  await Promise.all(
    decided.map(({ item, outcome, judgements }) =>
      record(s1, kind, item, { jev: outcome, judgements, reviewed: needs.includes(item) }),
    ),
  );
  return decided.flatMap((d) => d.judgements);
}
