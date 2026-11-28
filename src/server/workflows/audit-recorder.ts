import "server-only";
import type { CallRecord, CallResult } from "../ai/provider";
import type { Db } from "../db/client";
import { insertStep, type EventType, type RunEvent, type StepRow } from "../db/queries/events";
import type { S1StepRow } from "../system1/records";

/**
 * Numbers each model call within its role: 1 for a first try, 2+ for retries after an invalid reply; a valid
 * reply resets the count. Parallel calls of one role (the specialists) share a counter, so theirs is a guide.
 */
export function attemptCounter() {
  const failures = new Map<string, number>();
  return (role: string, ok: boolean): number => {
    const attempt = (failures.get(role) ?? 0) + 1;
    if (ok) failures.delete(role);
    else failures.set(role, attempt);
    return attempt;
  };
}

/**
 * Step rows are written without the audit waiting for each one: one write after another cost about a third of a
 * second each on the live database, which added up to about half a minute per audit. A failed write is kept and
 * thrown by the next write or by `flush`, so a database failure still stops the run (spec §5.3 Failure).
 */
function writeQueue() {
  const pending = new Set<Promise<void>>();
  let failure: unknown = null;
  return {
    add(write: () => Promise<void>): Promise<void> {
      if (failure) return Promise.reject(failure);
      const p: Promise<void> = write()
        .catch((error: unknown) => {
          failure ??= error;
        })
        .finally(() => pending.delete(p));
      pending.add(p);
      return Promise.resolve();
    },
    async flush(): Promise<void> {
      await Promise.all([...pending]);
      if (failure) throw failure;
    },
  };
}

/** Writes step rows: one per event and one per model call, with ids `<runId>:<seq>` so retries are no-ops. */
export function recorder(database: Db, runId: string) {
  let seq = 0;
  const event = (type: EventType, emittedBy: string, data: Record<string, unknown> = {}): RunEvent => {
    seq += 1;
    return {
      id: `${runId}:${seq}`,
      seq,
      type,
      emittedBy,
      causationId: seq > 1 ? `${runId}:${seq - 1}` : null,
      correlationId: runId,
      timestamp: new Date().toISOString(),
      version: 1,
      data,
    };
  };
  const queue = writeQueue();
  const write = (row: StepRow) => queue.add(() => insertStep(database, runId, row));
  const records: CallRecord[] = [];
  const attempt = attemptCounter();
  return {
    records,
    /** Waits for every step row written so far; throws the first failed write. */
    flush: () => queue.flush(),
    emit: async (type: EventType, by: string, data?: Record<string, unknown>) =>
      write({ agent: by, event: event(type, by, data) }),
    // A successful call arrives with its validated output (CallResult); it is kept in `steps.output` so the
    // activity feed and the Agents tab can show what the agent answered. Failed attempts carry `error`.
    // System 1's rows (spec §5.10.6): `system1.judged` and `system1.fallback`, with Jev's model, tokens and cost.
    s1Sink: async (row: S1StepRow) =>
      write({
        agent: row.agent,
        model: row.model,
        tokensIn: row.tokensIn,
        costUsd: row.costUsd,
        ms: row.ms,
        output: row.output ?? undefined,
        event: event(row.type, row.agent, row.data),
      }),
    onCall: async (r: CallRecord | CallResult<unknown>) => {
      records.push(r);
      const data = { ok: r.ok, error: r.error ?? null, tier: r.tier, attempt: attempt(r.role, r.ok) };
      await write({
        agent: r.role,
        model: r.model,
        tokensIn: r.tokensIn,
        tokensOut: r.tokensOut,
        costUsd: r.costUsd,
        ms: r.ms,
        output: "output" in r ? r.output : undefined,
        event: event("run.step.finished", r.role, data),
      });
    },
  };
}

export type Recorder = ReturnType<typeof recorder>;
