import "server-only";
import { RefusedError } from "@/lib/errors";
import { log } from "@/lib/log";

/**
 * Code's check on a question before any model sees it (AC-23): it must not be empty and must fit in
 * MAX_QUESTION characters. These are size limits, not rules on what can be asked: everything else goes to
 * the Ask key as a labelled data block.
 */
export const MAX_QUESTION = 500;

/** Lower case, collapsed spaces, punctuation stripped: the cache key for repeated questions (AC-27). */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function screenQuestion(question: string, runId: string): string {
  const text = question.trim();
  const reason = !text
    ? "empty question"
    : text.length > MAX_QUESTION
      ? `longer than ${MAX_QUESTION} characters`
      : null;
  if (reason) {
    log("warn", "guardrail.triggered", { runId, guard: "question", reason });
    throw new RefusedError(
      reason === "empty question"
        ? "Type a question about this file."
        : `Questions can be at most ${MAX_QUESTION} characters. Try a shorter one.`,
      { reason },
    );
  }
  return text;
}
