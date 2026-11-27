import { z } from "zod";
import type { AnswerResponse } from "@/server/workflows/ask-context";

/**
 * Ask history kept in the browser (localStorage), so answers survive a page refresh. Pure helpers: every
 * storage access goes through a `HistoryStorage` that may be null or throw (private window, blocked site
 * data, quota), and the panel works without it. One versioned blob per target, newest first, at most
 * HISTORY_CAP answers, nothing older than the 72-hour retention the server applies to uploads. Answers are
 * already masked results; nothing else (no passcode, no secret) is ever stored.
 */
export type AskTarget = { uploadId: string } | { sampleId: string };

export interface StoredAnswer {
  savedAt: number;
  answer: AnswerResponse;
}

export type HistoryStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const HISTORY_VERSION = 1;
export const HISTORY_CAP = 50;
export const RETENTION_MS = 72 * 60 * 60 * 1000;
/** Rows kept per answer when a full write does not fit the storage quota. */
export const TRIMMED_ROWS = 20;

export const historyKey = (target: AskTarget): string =>
  "sampleId" in target ? `two-key-ask:sample:${target.sampleId}` : `two-key-ask:upload:${target.uploadId}`;

const strings = z.array(z.string());
// Checks every field AnswerCard reads; other fields pass through untouched.
const answerSchema = z.looseObject({
  question: z.string(),
  text: z.string(),
  verifiedBy: z.enum(["two_keys", "one_path", "refused", "not_answerable"]),
  interpretation: z.record(z.string(), z.string()),
  result: z.looseObject({ columns: strings, rows: z.array(z.record(z.string(), z.unknown())) }).nullable(),
  cached: z.boolean(),
  uploadId: z.string(),
  usage: z.looseObject({
    calls: z.number(),
    tokensIn: z.number(),
    tokensOut: z.number(),
    costUsd: z.number(),
    ms: z.number(),
  }),
  clarify: z.looseObject({ choices: strings }).optional(),
  missing: strings.optional(),
  keys: z
    .looseObject({
      plan: z.looseObject({
        kind: z.string(),
        groupBy: strings,
        filters: z.array(z.looseObject({ dimension: z.string(), values: strings })),
      }),
      agree: z.boolean(),
      detail: z.string(),
    })
    .optional(),
  formula: z.string().optional(),
  rowsUsed: z.number().optional(),
  path: z.enum(["plan", "sql"]).optional(),
});
const entrySchema = z.object({ savedAt: z.number().finite(), answer: answerSchema });
const blobSchema = z.object({ version: z.literal(HISTORY_VERSION), answers: z.array(z.unknown()) });

const fresh = (entry: StoredAnswer, now: number) =>
  entry.savedAt <= now && now - entry.savedAt < RETENTION_MS;

/** Reads a stored blob: wrong version, bad JSON or a malformed entry is dropped, never thrown. */
export function parseHistory(raw: string | null, now: number): StoredAnswer[] {
  if (!raw) return [];
  let blob: z.infer<typeof blobSchema>;
  try {
    blob = blobSchema.parse(JSON.parse(raw));
  } catch {
    return [];
  }
  const entries = blob.answers.flatMap((item) => {
    const parsed = entrySchema.safeParse(item);
    return parsed.success ? [parsed.data as unknown as StoredAnswer] : [];
  });
  return mergeHistory(entries, [], now);
}

export const serializeHistory = (entries: StoredAnswer[]): string =>
  JSON.stringify({ version: HISTORY_VERSION, answers: entries });

/** Same question (case, spacing and punctuation ignored) saved at the same moment is the same answer. */
const identity = (entry: StoredAnswer) =>
  `${entry.answer.question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()}|${entry.savedAt}`;

/** Union of two lists: duplicates and expired entries dropped, newest first, capped. */
export function mergeHistory(a: StoredAnswer[], b: StoredAnswer[], now: number): StoredAnswer[] {
  const seen = new Set<string>();
  return [...a, ...b]
    .filter((entry) => fresh(entry, now))
    .sort((x, y) => y.savedAt - x.savedAt)
    .filter((entry) => {
      const id = identity(entry);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, HISTORY_CAP);
}

/** Keeps the first `rows` result rows of each answer. */
export const trimRows = (entries: StoredAnswer[], rows: number): StoredAnswer[] =>
  entries.map((e) =>
    e.answer.result && e.answer.result.rows.length > rows
      ? {
          ...e,
          answer: { ...e.answer, result: { ...e.answer.result, rows: e.answer.result.rows.slice(0, rows) } },
        }
      : e,
  );

export function loadHistory(storage: HistoryStorage | null, target: AskTarget, now: number): StoredAnswer[] {
  try {
    return parseHistory(storage?.getItem(historyKey(target)) ?? null, now);
  } catch {
    return [];
  }
}

const tryWrite = (storage: HistoryStorage, key: string, entries: StoredAnswer[]): boolean => {
  try {
    if (entries.length === 0) storage.removeItem(key);
    else storage.setItem(key, serializeHistory(entries));
    return true;
  } catch {
    return false;
  }
};

/**
 * Writes the list; when it does not fit, retries with result rows trimmed, then with the oldest half
 * dropped, until one write succeeds. Returns false when nothing could be stored.
 */
export function saveHistory(
  storage: HistoryStorage | null,
  target: AskTarget,
  entries: StoredAnswer[],
  now: number,
): boolean {
  if (!storage) return false;
  const key = historyKey(target);
  const kept = mergeHistory(entries, [], now);
  if (tryWrite(storage, key, kept)) return true;
  for (let list = trimRows(kept, TRIMMED_ROWS); list.length > 0; list = list.slice(0, list.length >> 1))
    if (tryWrite(storage, key, list)) return true;
  return false;
}
