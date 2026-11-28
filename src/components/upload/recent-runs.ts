import { z } from "zod";
import { RETENTION_MS, type HistoryStorage } from "@/components/ask/ask-history";

/**
 * The audits this browser started, so the home page can list them (there is no sign-in, so the server
 * cannot know which runs are "yours"). One versioned blob in localStorage, newest first, at most RECENT_CAP
 * entries, nothing older than the 72-hour retention. Every storage access may fail; the app works without it.
 */
export const RECENT_KEY = "two-key-runs";
export const RECENT_VERSION = 1;
export const RECENT_CAP = 20;

export interface RecentRun {
  runId: string;
  fileName: string;
  startedAt: number;
}

const blobSchema = z.object({
  version: z.literal(RECENT_VERSION),
  runs: z.array(z.object({ runId: z.string().min(1), fileName: z.string(), startedAt: z.number() })),
});

const fresh = (runs: RecentRun[], now: number) =>
  runs.filter((r) => r.startedAt <= now && now - r.startedAt < RETENTION_MS);

/** The fresh runs in a stored blob; anything missing or malformed gives an empty list. */
export function parseRecentRuns(raw: string | null, now: number): RecentRun[] {
  try {
    const parsed = blobSchema.safeParse(JSON.parse(raw ?? "null"));
    return parsed.success ? fresh(parsed.data.runs, now) : [];
  } catch {
    return [];
  }
}

export function readRecentRuns(storage: HistoryStorage | null, now: number): RecentRun[] {
  try {
    return parseRecentRuns(storage?.getItem(RECENT_KEY) ?? null, now);
  } catch {
    return [];
  }
}

/** Adds (or moves to the top) one run, then writes back the fresh, capped list. */
export function addRecentRun(storage: HistoryStorage | null, run: RecentRun, now: number): RecentRun[] {
  const runs = [run, ...readRecentRuns(storage, now).filter((r) => r.runId !== run.runId)].slice(
    0,
    RECENT_CAP,
  );
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify({ version: RECENT_VERSION, runs }));
  } catch {
    // Storage full or blocked: the list just isn't remembered.
  }
  return runs;
}

/** The browser's localStorage, or null when it is unavailable (server render, private mode, blocked). */
export function browserStorage(): HistoryStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Remembers an audit this browser started; a no-op when storage is unavailable. */
export function rememberRun({ runId, fileName }: { runId: string; fileName: string }): void {
  addRecentRun(browserStorage(), { runId, fileName, startedAt: Date.now() }, Date.now());
}
