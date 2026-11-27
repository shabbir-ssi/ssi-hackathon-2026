"use client";

import { useRouter } from "next/navigation";
import { useEffect, useReducer, useState } from "react";
import { feedItem, type FeedItem } from "./live-feed";
import { applyEvent, initialState, LIVE_EVENT_TYPES, type LiveEvent, type LiveState } from "./live-state";

/**
 * The run's step events over SSE, folded into the live state and feed. EventSource reconnects by itself and
 * sends Last-Event-ID, so the server resumes where it stopped; replays are ignored by sequence number.
 * On success the page refreshes into the finished result after a short "Done"; a failure stays on screen.
 * If the stream never delivers the end (a dropped connection, a platform time limit), the periodic refresh
 * below still moves the page on.
 */
export const DONE_PAUSE_MS = 1200;
const FALLBACK_REFRESH_MS = 9000;
const ERRORS_BEFORE_REFRESH = 3;

interface Live {
  state: LiveState;
  feed: FeedItem[];
}

/** `ended`: the server already shows the run as finished, so the stream is only replayed once. */
export function useRunStream(runId: string, packLabels: Record<string, string>, ended = false): Live {
  const router = useRouter();
  const [live, dispatch] = useReducer(
    (acc: Live, event: LiveEvent): Live => {
      const state = applyEvent(acc.state, event);
      if (state === acc.state) return acc;
      const item = feedItem(event, packLabels);
      return { state, feed: item ? [...acc.feed, item] : acc.feed };
    },
    undefined,
    () => ({ state: initialState(), feed: [] }),
  );
  useEffect(() => {
    const source = new EventSource(`/api/runs/${runId}/stream`);
    let failures = 0;
    const onEvent = (e: MessageEvent<string>) => {
      failures = 0;
      const event = JSON.parse(e.data) as LiveEvent;
      dispatch(event);
      if (event.type === "run.finished") source.close();
    };
    // The server ends each stream after ~50 s, so one error per reconnect is normal; several in a row with
    // no event between them, or a stream the browser gave up on, mean the page should ask the server.
    const onError = () => {
      if (ended) return source.close();
      failures += 1;
      if (source.readyState !== EventSource.CLOSED && failures < ERRORS_BEFORE_REFRESH) return;
      failures = 0;
      router.refresh();
    };
    for (const type of LIVE_EVENT_TYPES) source.addEventListener(type, onEvent);
    source.addEventListener("error", onError);
    return () => source.close();
  }, [runId, router, ended]);
  const outcome = live.state.outcome.kind;
  // Fallback for a missed run.finished: the server re-renders the page, which leaves the live view as soon as
  // the run is done or failed. Cheap: one page request every few seconds, only while this view is mounted.
  useEffect(() => {
    if (outcome !== "running" || ended) return;
    const timer = window.setInterval(() => router.refresh(), FALLBACK_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [outcome, router, ended]);
  useEffect(() => {
    if (outcome !== "done") return;
    const timer = window.setTimeout(() => router.refresh(), DONE_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [outcome, router]);
  return live;
}

/** Wall-clock milliseconds, ticking once a second while `running`; null until mounted (no hydration skew). */
export function useNow(running: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = running ? window.setInterval(tick, 1000) : undefined;
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [running]);
  return now;
}
