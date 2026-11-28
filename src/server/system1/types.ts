import "server-only";

/**
 * System 1's public types (spec §5.5). `S1Judgement` is a must-not-change shape: later steps, the result screen
 * and the evals read it. A request is built once and answered by Jev or, the same request, by the typed judge.
 */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export interface ChoiceQ {
  type: "choice";
  instructions: string;
  criteria: Record<string, string | null>;
}

export interface NoulQ {
  type: "noul";
  instructions: string;
  criteria?: { true?: string; false?: string };
}

export interface S1Request {
  state: Json;
  questions: Record<string, ChoiceQ | NoulQ>;
}

export type S1Answer =
  { type: "choice"; probabilities: Record<string, number> } | { type: "noul"; noul: number };
export type S1Answers = Record<string, S1Answer>;

export type Band = "act" | "review" | "hand_off";
export type S1Job = "domain" | "column" | "injection" | "applicability" | "claim" | "route";

export interface S1Judgement {
  job: S1Job;
  /** Column id, finding id, sentence id, or "question". Column readings use `<column>.<reading>` (see bands). */
  subject: string;
  /** The chosen option, or yes / no. */
  answer: string | boolean;
  /** The top option's probability, or the Noul value. */
  probability: number;
  band: Band;
  /** Who gave the answer that was used. */
  source: "jev" | "claude";
  /** Jev's answer, when Claude's was used instead. */
  also?: { source: "jev"; probability: number };
  /** Set when a hand-off was resolved. */
  resolvedBy?: "ai_analyst" | "question_guard";
  model: string;
  ms: number;
}

/** One typed question for one subject: what a stage hands to the judge. */
export interface S1Item {
  /** The subject (column id, finding id, sentence id or "question"); unique within a stage. */
  id: string;
  request: S1Request;
}

/** Why a typed question did not take Jev's answer (spec §5.10.6), recorded on a `system1.fallback` event. */
export type FallbackTrigger =
  | "kill_switch"
  | "missing_key"
  | "jev_error"
  | "timeout"
  | "rate_limited"
  | "invalid_reply"
  | "review_band"
  | "jev_failures"
  | "token_cap"
  | "s1_stop";
