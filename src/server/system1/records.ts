import "server-only";
import type { FallbackTrigger, S1Job, S1Judgement } from "./types";

/**
 * Step records for System 1 (spec §5.10.6). Every typed request becomes one `system1.judged` row holding its
 * final judgements, with `agent: "system1:<job>"`, the Jev model, its input tokens, cost and time when Jev was
 * asked. A request that did not use Jev's answer is preceded by a `system1.fallback` row naming the trigger.
 * The typed judge's own call is recorded by the caller's `onCall` like any Claude call (role `typed_judge`).
 * The workflow turns these rows into `steps` rows with its own event ids.
 */
export interface S1StepRow {
  agent: string;
  model: string | null;
  tokensIn: number;
  costUsd: number;
  ms: number;
  output: unknown;
  type: "system1.judged" | "system1.fallback";
  data: Record<string, unknown>;
}

export type S1Sink = (row: S1StepRow) => Promise<void> | void;

/** What happened when Jev was (or was not) asked one request. */
export interface JevAttempt {
  model: string | null;
  tokensIn: number;
  costUsd: number;
  ms: number;
  trigger: FallbackTrigger | null;
  error: string | null;
}

export function fallbackRow(job: S1Job, subject: string, attempt: JevAttempt): S1StepRow {
  return {
    agent: `system1:${job}`,
    model: null,
    tokensIn: 0,
    costUsd: 0,
    ms: 0,
    output: null,
    type: "system1.fallback",
    data: { job, subject, trigger: attempt.trigger, error: attempt.error, answeredBy: "typed_judge" },
  };
}

export function judgedRow(
  job: S1Job,
  subject: string,
  attempt: JevAttempt,
  judgements: S1Judgement[],
): S1StepRow {
  return {
    agent: `system1:${job}`,
    model: attempt.model,
    tokensIn: attempt.tokensIn,
    costUsd: attempt.costUsd,
    ms: attempt.ms,
    output: { judgements },
    type: "system1.judged",
    data: { job, subject, judgements, trigger: attempt.trigger },
  };
}
