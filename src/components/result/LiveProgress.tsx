"use client";

import type { DomainQuestion } from "@/server/workflows/domain";
import { DomainChooser } from "./DomainChooser";
import { clock, liveSummary } from "./live-feed";
import { activeIndex, STAGES, stageStatuses, withFailure, withPause, type LiveState } from "./live-state";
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
  uploadId: string;
  startedAt?: string;
  packLabels: Record<string, string>;
  /** Set when the server already shows the run as failed (its stored error). */
  failedError?: string;
  /** Set when the server already shows the run as paused for the user's choice of domain (§9 #38). */
  question?: DomainQuestion;
}

const TITLE: Record<LiveState["outcome"]["kind"], string> = {
  running: "Auditing your file",
  done: "Audit complete",
  paused: "Paused — your choice needed",
  failed: "Audit stopped",
};

function StatusDot({ kind, reduce }: { kind: LiveState["outcome"]["kind"]; reduce: boolean }) {
  const tone = { running: "bg-model", done: "bg-accent", paused: "bg-warn", failed: "bg-bad" }[kind];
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

/** The stage to keep in view: the running one, else where the run stopped or paused, else the last. */
function focusOf(state: LiveState, active: number): number {
  if (active >= 0) return active;
  if (state.failedAt !== null) return state.failedAt;
  return state.outcome.kind === "paused" ? state.cursor : STAGES.length - 1;
}

/** What a paused run asks: from its stream, else from the server's copy. */
function questionOf(state: LiveState, fromServer: DomainQuestion | undefined) {
  return state.outcome.kind === "paused" ? (state.question ?? fromServer) : undefined;
}

export function LiveProgress({ runId, uploadId, startedAt, packLabels, failedError, question }: Props) {
  const reduce = useReduceMotion();
  const live = useRunStream(runId, packLabels, failedError !== undefined || question !== undefined);
  const feed = live.feed;
  const end = feed.at(-1)?.timestamp ?? startedAt ?? new Date(0).toISOString();
  const state = withPause(withFailure(live.state, failedError, end), question, end);
  const clocks = useClocks(state, startedAt ?? feed[0]?.timestamp);
  const active = activeIndex(state);
  const statuses = stageStatuses(state);
  const asking = questionOf(state, question);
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
      {asking ? (
        <DomainChooser question={asking} uploadId={uploadId} reduce={reduce} />
      ) : (
        <LiveNow state={state} active={active} stageMs={clocks.stageMs} />
      )}
      <LiveTracker state={state} statuses={statuses} focus={focusOf(state, active)} reduce={reduce} />
      <div className="grid gap-6 border-t border-line pt-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <LiveCounters counters={state.counters} />
        <LiveFeed items={feed} startMs={clocks.startMs} reduce={reduce} />
      </div>
    </section>
  );
}
