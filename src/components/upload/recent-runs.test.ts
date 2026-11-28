import { describe, expect, it } from "vitest";
import { RETENTION_MS, type HistoryStorage } from "@/components/ask/ask-history";
import { addRecentRun, RECENT_CAP, RECENT_KEY, readRecentRuns } from "./recent-runs";

function fakeStorage(): HistoryStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const now = 1_800_000_000_000;

describe("recent runs", () => {
  it("keeps the newest first, moves a repeated run to the top, and caps the list", () => {
    const s = fakeStorage();
    for (let i = 0; i < RECENT_CAP + 5; i += 1)
      addRecentRun(s, { runId: `r${i}`, fileName: `f${i}.csv`, startedAt: now + i }, now + i);
    addRecentRun(s, { runId: "r10", fileName: "f10.csv", startedAt: now + 100 }, now + 100);
    const runs = readRecentRuns(s, now + 100);
    expect(runs).toHaveLength(RECENT_CAP);
    expect(runs[0]?.runId).toBe("r10");
    expect(runs.filter((r) => r.runId === "r10")).toHaveLength(1);
  });

  it("drops runs older than the 72-hour retention", () => {
    const s = fakeStorage();
    addRecentRun(s, { runId: "old", fileName: "a.csv", startedAt: now }, now);
    expect(readRecentRuns(s, now + RETENTION_MS + 1)).toEqual([]);
  });

  it("returns nothing for missing, malformed or wrong-version data, and survives a broken storage", () => {
    const s = fakeStorage();
    expect(readRecentRuns(null, now)).toEqual([]);
    s.data.set(RECENT_KEY, "{not json");
    expect(readRecentRuns(s, now)).toEqual([]);
    s.data.set(RECENT_KEY, JSON.stringify({ version: 99, runs: [] }));
    expect(readRecentRuns(s, now)).toEqual([]);
    const broken: HistoryStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => undefined,
    };
    expect(addRecentRun(broken, { runId: "x", fileName: "x.csv", startedAt: now }, now)).toHaveLength(1);
  });
});
