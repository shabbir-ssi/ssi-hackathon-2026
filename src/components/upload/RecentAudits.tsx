"use client";

import { FileText } from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { browserStorage, parseRecentRuns, RECENT_KEY } from "./recent-runs";

/**
 * "Your recent audits": the runs this browser started in the last 72 hours (kept in localStorage; there is
 * no sign-in). Renders nothing on the server and until storage has been read, so hydration never differs.
 */
function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/** The stored list plus the time it was read, cached so the snapshot is stable until storage changes. */
interface Snapshot {
  raw: string | null;
  now: number;
}
let cached: Snapshot = { raw: null, now: 0 };

function snapshot(): Snapshot {
  let raw: string | null = null;
  try {
    raw = browserStorage()?.getItem(RECENT_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (raw !== cached.raw || cached.now === 0) cached = { raw, now: Date.now() };
  return cached;
}

const serverSnapshot = (): Snapshot | null => null;

function ago(startedAt: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - startedAt) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

export function RecentAudits() {
  const snap = useSyncExternalStore<Snapshot | null>(subscribe, snapshot, serverSnapshot);
  const runs = useMemo(() => (snap ? parseRecentRuns(snap.raw, snap.now) : []), [snap]);
  if (!snap || runs.length === 0) return null;
  const now = snap.now;
  return (
    <section aria-labelledby="recent" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="recent" className="font-heading text-xl font-bold tracking-tight">
          Your recent audits
        </h2>
        <span className="text-xs text-muted">Kept in this browser for 72 hours</span>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {runs.map((r) => (
          <li key={r.runId}>
            <Link
              href={`/runs/${r.runId}`}
              className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2.5 text-sm hover:border-line-strong"
            >
              <FileText aria-hidden className="size-4 shrink-0 text-accent" />
              <span className="min-w-0 flex-1 truncate font-medium">{r.fileName}</span>
              <span className="shrink-0 text-xs text-muted">{ago(r.startedAt, now)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
