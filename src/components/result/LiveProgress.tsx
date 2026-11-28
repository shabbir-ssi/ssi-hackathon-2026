"use client";

import { clock, liveSummary } from "./live-feed";
import { activeIndex, STAGES, stageStatuses, withFailure, type LiveState } from "./live-state";
import { LiveCounters } from "./LiveCounters";
import { LiveFeed } from "./LiveFeed";
import { LiveNow } from "./LiveNow";
import { LiveTracker } from "./LiveTracker";
import { useReduceMotion } from "@/components/ui/use-reduce-motion";
import { useNow, useRunStream } from "./use-run-stream";

/**
 * While an audit runs: the pipeline stage by stage, what is happening now and who is doing it, running
 * totals and the activity log, all rebuilt from the run's streamed step events (live-state.ts).
 */
interface Props {
  runId: string;
  startedAt?: string;
  packLabels: Record<string, string>;
  /** Set when the server already shows the run as failed (its stored error). */
  failedError?: string;
}

const TITLE: Record<LiveState["outcome"]["kind"], string> = {
  running: "Auditing your file",
  done: "Audit complete",
  failed: "Audit stopped",
};

function StatusDot({ kind, reduce }: { kind: LiveState["outcome"]["kind"]; reduce: boolean }) {
  const tone = { running: "bg-model", done: "bg-accent", failed: "bg-bad" }[kind];
  return (
    <span aria-hidden className="relative flex size-2">
      {kind === "running" && !reduce ? (
        <span className={`absolute inset-0 animate-ping rounded-full opacity-60 ${tone}`} />
      ) : null}
      <span className={`relative size-2 rounded-full ${tone}`} />
    </span>
  );
}

/** Milliseconds since the run started and since the current stage started; null until the clock mounts. */
function useClocks(state: LiveState, startedAt: string | undefined) {
  const outcome = state.outcome;
  const now = useNow(outcome.kind === "running");
  const startMs = Date.parse(startedAt ?? "") || null;
  if (now === null || startMs === null) return { startMs, totalMs: null, stageMs: null };
  const end = outcome.kind === "running" ? now : Date.parse(outcome.at);
  const stageStart = Date.parse(state.activeSince ?? "") || startMs;
  return { startMs, totalMs: end - startMs, stageMs: Math.max(0, now - stageStart) };
}

/** The stage to keep in view: the running one, else where the run stopped, else the last. */
function focusOf(state: LiveState, active: number): number {
  if (active >= 0) return active;
  return state.failedAt ?? STAGES.length - 1;
}

export function LiveProgress({ runId, startedAt, packLabels, failedError }: Props) {
  const reduce = useReduceMotion();
  const live = useRunStream(runId, packLabels, failedError !== undefined);
  const feed = live.feed;
  const end = feed.at(-1)?.timestamp ?? startedAt ?? new Date(0).toISOString();
  const state = withFailure(live.state, failedError, end);
  const clocks = useClocks(state, startedAt ?? feed[0]?.timestamp);
  const active = activeIndex(state);
  const statuses = stageStatuses(state);
  return (
    <section
      aria-labelledby="live-title"
      className="space-y-5 rounded-lg border border-line bg-surface p-4 sm:p-5"
    >
      <p aria-live="polite" className="sr-only">
        {liveSummary(state, active)}
      </p>
      <header className="flex items-center justify-between gap-3">
        <h2 id="live-title" className="flex items-center gap-2.5 font-heading text-base font-medium text-fg">
          <StatusDot kind={state.outcome.kind} reduce={reduce} />
          {TITLE[state.outcome.kind]}
        </h2>
        <p className="tabular text-xs text-muted">
          Elapsed{" "}
          <span className="font-mono text-sm font-medium text-fg">
            {clocks.totalMs === null ? "—" : clock(clocks.totalMs)}
          </span>
        </p>
      </header>
      <LiveNow state={state} active={active} stageMs={clocks.stageMs} />
      <LiveTracker state={state} statuses={statuses} focus={focusOf(state, active)} reduce={reduce} />
      <div className="grid gap-6 border-t border-line pt-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <LiveCounters counters={state.counters} />
        <LiveFeed items={feed} startMs={clocks.startMs} reduce={reduce} />
      </div>
    </section>
  );
}
