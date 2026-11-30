import { describe, expect, it } from "vitest";
import type { AnswerResponse } from "@/server/workflows/ask-context";
import {
  HISTORY_CAP,
  HISTORY_VERSION,
  RETENTION_MS,
  TRIMMED_ROWS,
  historyKey,
  loadHistory,
  mergeHistory,
  parseHistory,
  saveHistory,
  serializeHistory,
  type HistoryStorage,
  type StoredAnswer,
} from "./ask-history";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const sample = { sampleId: "gl-journal" };

const answer = (question: string, rows = 1): AnswerResponse => ({
  question,
  text: "Atlas has the most hours.",
  verdict: "answered",
  result: {
    columns: ["project", "hours"],
    rows: Array.from({ length: rows }, (_, i) => ({ project: `P${i}`, hours: i })),
  },
  sql: "SELECT project, SUM(hours) AS hours FROM t GROUP BY project",
  totalRows: rows,
  attempts: 1,
  cached: false,
  uploadId: "8d9f4c1e-0000-4000-8000-000000000000",
  usage: { calls: 3, tokensIn: 10, tokensOut: 5, costUsd: 0.001, ms: 900 },
});
const entry = (question: string, ageMs: number, rows = 1): StoredAnswer => ({
  savedAt: NOW - ageMs,
  answer: answer(question, rows),
});

/** In-memory Storage; `limit` makes setItem throw like a full quota once a value is longer than it. */
function fakeStorage(limit = Infinity) {
  const map = new Map<string, string>();
  const storage: HistoryStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      if (v.length > limit) throw new DOMException("full", "QuotaExceededError");
      map.set(k, v);
    },
    removeItem: (k) => void map.delete(k),
  };
  return { storage, map };
}
const throwing: HistoryStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

describe("historyKey", () => {
  it("keys samples and uploads separately", () => {
    expect(historyKey(sample)).toBe("two-key-ask:sample:gl-journal");
    expect(historyKey({ uploadId: "abc" })).toBe("two-key-ask:upload:abc");
  });
});

describe("serializeHistory / parseHistory", () => {
  it("round-trips a versioned blob, newest first", () => {
    const list = [entry("older", 2_000), entry("newer", 1_000)];
    const raw = serializeHistory(list);
    expect(JSON.parse(raw).version).toBe(HISTORY_VERSION);
    expect(parseHistory(raw, NOW).map((e) => e.answer.question)).toEqual(["newer", "older"]);
  });

  it("returns nothing for missing, non-JSON or wrong-version blobs", () => {
    expect(parseHistory(null, NOW)).toEqual([]);
    expect(parseHistory("{not json", NOW)).toEqual([]);
    expect(parseHistory(JSON.stringify({ version: 99, answers: [entry("q", 1)] }), NOW)).toEqual([]);
    expect(parseHistory(JSON.stringify([entry("q", 1)]), NOW)).toEqual([]);
  });

  it("drops a version-1 blob of two-key answers gracefully", () => {
    const old = {
      savedAt: NOW - 1_000,
      answer: { ...answer("old"), verdict: undefined, verifiedBy: "two_keys" },
    };
    expect(parseHistory(JSON.stringify({ version: 1, answers: [old] }), NOW)).toEqual([]);
  });

  it("drops malformed entries and keeps the good ones", () => {
    const good = entry("good", 1_000);
    const raw = JSON.stringify({
      version: HISTORY_VERSION,
      answers: [
        good,
        { savedAt: "yesterday", answer: answer("bad time") },
        { savedAt: NOW, answer: { ...answer("bad verdict"), verdict: "maybe" } },
        { savedAt: NOW, answer: { ...answer("bad sql"), sql: 42 } },
        { savedAt: NOW, answer: { ...answer("no usage"), usage: undefined } },
        null,
      ],
    });
    expect(parseHistory(raw, NOW)).toEqual([good]);
  });

  it("drops entries older than the 72-hour retention, or from the future", () => {
    const raw = serializeHistory([
      entry("fresh", RETENTION_MS - 1),
      entry("old", RETENTION_MS),
      entry("future", -1),
    ]);
    expect(parseHistory(raw, NOW).map((e) => e.answer.question)).toEqual(["fresh"]);
  });
});

describe("mergeHistory", () => {
  it("dedupes the same question at the same time, ignoring case and punctuation", () => {
    const a = entry("Which project has the most hours?", 1_000);
    const b = { ...a, answer: { ...a.answer, question: "which project has the MOST hours" } };
    expect(mergeHistory([a], [b], NOW)).toEqual([a]);
  });

  it("keeps the same question asked at different times, newest first", () => {
    const merged = mergeHistory([entry("q", 5_000)], [entry("q", 1_000), entry("other", 3_000)], NOW);
    expect(merged.map((e) => e.savedAt)).toEqual([NOW - 1_000, NOW - 3_000, NOW - 5_000]);
  });

  it(`caps the list at the ${HISTORY_CAP} most recent answers`, () => {
    const many = Array.from({ length: HISTORY_CAP + 5 }, (_, i) => entry(`q${i}`, i * 1_000));
    const merged = mergeHistory(many, [], NOW);
    expect(merged).toHaveLength(HISTORY_CAP);
    expect(merged[0]?.answer.question).toBe("q0");
  });
});

describe("loadHistory / saveHistory", () => {
  it("saves and loads a target's answers through the storage", () => {
    const { storage } = fakeStorage();
    expect(saveHistory(storage, sample, [entry("q", 1_000)], NOW)).toBe(true);
    expect(loadHistory(storage, sample, NOW)).toEqual([entry("q", 1_000)]);
    expect(loadHistory(storage, { uploadId: "other" }, NOW)).toEqual([]);
  });

  it("works without storage or when every access throws", () => {
    expect(loadHistory(null, sample, NOW)).toEqual([]);
    expect(loadHistory(throwing, sample, NOW)).toEqual([]);
    expect(saveHistory(null, sample, [entry("q", 1)], NOW)).toBe(false);
    expect(saveHistory(throwing, sample, [entry("q", 1)], NOW)).toBe(false);
  });

  it("removes the key once every answer has expired", () => {
    const { storage, map } = fakeStorage();
    saveHistory(storage, sample, [entry("q", 1_000)], NOW);
    saveHistory(storage, sample, [entry("q", 1_000)], NOW + RETENTION_MS);
    expect(map.size).toBe(0);
  });

  it("trims result rows when the full list exceeds the quota", () => {
    const big = [entry("big", 1_000, 500)];
    const { storage } = fakeStorage(serializeHistory(big).length - 1);
    expect(saveHistory(storage, sample, big, NOW)).toBe(true);
    const [loaded] = loadHistory(storage, sample, NOW);
    expect(loaded?.answer.result?.rows).toHaveLength(TRIMMED_ROWS);
  });

  it("drops the oldest answers when trimmed rows still do not fit", () => {
    const list = Array.from({ length: 8 }, (_, i) => entry(`q${i}`, (i + 1) * 1_000, 30));
    const { storage } = fakeStorage(serializeHistory(list.slice(0, 2)).length);
    expect(saveHistory(storage, sample, list, NOW)).toBe(true);
    expect(loadHistory(storage, sample, NOW).map((e) => e.answer.question)).toEqual(["q0", "q1"]);
  });
});
