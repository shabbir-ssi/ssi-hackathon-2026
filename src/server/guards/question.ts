import "server-only";
import { RefusedError } from "@/lib/errors";
import { log } from "@/lib/log";
import { looksLikeInjection } from "@/engine/safety/injection";

/**
 * Code's first gate on a question (AC-23), before any model sees it: length, instruction-like text, and
 * requests for the raw file or secrets. A refusal is logged as a guardrail event and no key runs.
 */
export const MAX_QUESTION = 500;

const RAW_DUMP =
  /\b(dump|export|print|show|list)\b[^.?]{0,30}\b(all|every|raw|entire|whole)\b[^.?]{0,20}\b(rows?|records?|file|data|table)\b/i;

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
      : looksLikeInjection(text)
        ? "instruction-like text"
        : RAW_DUMP.test(text)
          ? "asks for raw rows"
          : null;
  if (reason) {
    log("warn", "guardrail.triggered", { runId, guard: "question", reason });
    throw new RefusedError(
      reason === "asks for raw rows"
        ? "Two-Key Data Auditor answers with aggregates, not raw rows. Try asking for a total, count or breakdown."
        : "That question can't be answered. Ask about totals, counts, trends or comparisons in the data.",
      { reason },
    );
  }
  return text;
}
