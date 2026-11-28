import type { OutputPreview } from "@/server/stream/output-preview";
import { STAGES } from "./live-state";
import { seconds, usd } from "./types";

/**
 * What an activity row shows when it is opened: for a model call, the agent's validated reply (or, for a
 * failed attempt, the exact error, the finish reason, the start of the raw reply and what happens next) with
 * its usage; for other events, the facts the event carries. Pure: every value is copied from event data.
 */
export type DetailTone = "model" | "good" | "warn" | "bad" | "neutral";

export interface DetailError {
  message: string;
  /** Why the model stopped ("length" = cut off at the reply limit), when the error says. */
  finish?: string;
  /** The first characters of the raw reply, when the error quotes them. */
  reply?: string;
}

export interface FeedDetail {
  tone: DetailTone;
  facts: [label: string, value: string][];
  error?: DetailError;
  /** What the pipeline does next, after a failure. */
  next?: string;
  lists?: { label: string; items: string[] }[];
  response?: OutputPreview;
}

type Tier = "fast" | "strong";

/** One model call, from a live event or a stored step row (the same fields either way). */
export interface CallInput {
  agent: string;
  model: string | null;
  tier: Tier | null;
  attempt?: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  ms: number;
  ok: boolean;
  error?: string;
  output?: OutputPreview;
}

export const TIER_MODEL: Record<Tier, string> = { fast: "Claude Haiku", strong: "Claude Sonnet" };

/** "claude-sonnet-5-5" → "Claude Sonnet"; an unrecognised id is shown as it is. */
export function modelName(id: string): string {
  const family = /(haiku|sonnet|opus|fable)/i.exec(id)?.[1];
  return family ? `Claude ${family[0]?.toUpperCase()}${family.slice(1).toLowerCase()}` : id;
}

const FINISH = /\s*\(finish: ([^)]+)\)\s*$/;
const REPLY = " · reply starts: ";

/** Splits the provider's error text into the message, the finish reason and the quoted reply start. */
export function parseCallError(raw: string): DetailError {
  const finish = FINISH.exec(raw)?.[1]?.trim();
  const body = raw.replace(FINISH, "");
  const at = body.indexOf(REPLY);
  const message = (at < 0 ? body : body.slice(0, at)).trim() || "the reply did not match the schema";
  const reply = at < 0 ? "" : body.slice(at + REPLY.length).trim();
  return { message, ...(finish ? { finish } : {}), ...(reply ? { reply } : {}) };
}

const STRONG_PLAN: Tier[] = ["strong", "strong"];

/** The tiers a role tries, in order (provider.ts): its own twice, then the strong model for fast roles. */
export function attemptPlan(agent: string): Tier[] {
  const tier = STAGES.find((s) => s.id === agent)?.tier ?? "fast";
  return tier === "fast" ? ["fast", "fast", "strong"] : STRONG_PLAN;
}

/** Roles whose last failure costs an answer, not the run (`semantic_typer` on runs stored before System 1). */
const GOES_ON: Record<string, string> = {
  semantic_typer: "No retries left — the audit goes on without column meanings",
  typed_judge: "No retries left — the unanswered typed questions are handed to the next reader",
};

/** What happens after a failed attempt, from the role's retry plan. */
export function nextStep(call: Pick<CallInput, "agent" | "tier" | "attempt">, finish?: string): string {
  if (call.attempt === undefined) return "Retrying";
  const role = attemptPlan(call.agent);
  // A Sonnet redo or tie-break of a Haiku role runs on the strong plan from its first attempt.
  const plan = call.tier === "strong" && role[call.attempt - 1] === "fast" ? STRONG_PLAN : role;
  const next = plan[call.attempt];
  if (!next) return GOES_ON[call.agent] ?? "No retries left — the audit stops";
  const failed = call.tier ?? plan[call.attempt - 1];
  const longer = finish === "length" ? " with a longer reply limit" : "";
  const verb = next === failed ? "Retrying on" : "Escalating to";
  return `${verb} ${TIER_MODEL[next]}${longer}`;
}

const n = (v: number) => v.toLocaleString("en-US");

function callFacts(call: CallInput): [string, string][] {
  const facts: [string, string][] = [];
  if (call.model) facts.push(["Model", modelName(call.model)], ["Model id", call.model]);
  if (call.tier) facts.push(["Tier", call.tier]);
  if (call.attempt !== undefined)
    facts.push(["Attempt", `${call.attempt} of ${attemptPlan(call.agent).length}`]);
  facts.push(
    ["Tokens in", n(call.tokensIn)],
    ["Tokens out", n(call.tokensOut)],
    ["Cost", usd(call.costUsd)],
    ["Time", seconds(call.ms)],
  );
  return facts;
}

export function callDetail(call: CallInput): FeedDetail {
  const facts = callFacts(call);
  if (call.ok) return { tone: "model", facts, ...(call.output ? { response: call.output } : {}) };
  const error = parseCallError(call.error ?? "");
  return { tone: "warn", facts, error, next: nextStep(call, error.finish) };
}

const TIMEOUT = /time(d)?\s*out|timeout|aborted/i;

/** A failed attempt in a few words, e.g. "reply cut off — retrying on Claude Haiku with a longer reply limit". */
export function failedShort(call: Pick<CallInput, "agent" | "tier" | "attempt" | "error">): string {
  const error = parseCallError(call.error ?? "");
  const what = TIMEOUT.test(error.message)
    ? "timed out"
    : error.finish === "length"
      ? "reply cut off"
      : "reply not valid";
  const step = nextStep(call, error.finish);
  return `${what} — ${step[0]?.toLowerCase()}${step.slice(1)}`;
}
