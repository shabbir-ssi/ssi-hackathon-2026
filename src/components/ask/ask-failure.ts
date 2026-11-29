import type { StoredAnswer } from "./ask-history";

/**
 * A question that got no answer stays in the Ask list as a card (owner, 2026-11-29): the question and
 * "Not answered: <reason>". Kept for the page's life only; answers alone go to the browser's history.
 */
export interface FailedQuestion {
  question: string;
  reason: string;
  at: number;
}

export type AskItem =
  | { kind: "answer"; at: number; entry: StoredAnswer }
  | { kind: "failed"; at: number; failed: FailedQuestion };

export const NETWORK_REASON = "the request did not reach the server. Check your connection and try again";
export const UNREADABLE_REASON = "the server's reply could not be read";

/** The reason a request failed, from the API's `{ error: { message } }` body when it has one. */
export function failureReason(body: unknown): string {
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  if (typeof message !== "string" || !message.trim()) return UNREADABLE_REASON;
  return message.trim().replace(/\.$/, "");
}

/** Answers and failures together, newest first. */
export function askItems(entries: readonly StoredAnswer[], failures: readonly FailedQuestion[]): AskItem[] {
  return [
    ...entries.map((entry): AskItem => ({ kind: "answer", at: entry.savedAt, entry })),
    ...failures.map((failed): AskItem => ({ kind: "failed", at: failed.at, failed })),
  ].sort((a, b) => b.at - a.at);
}
