import { describe, expect, it } from "vitest";
import type { AnswerResponse } from "@/server/workflows/ask-context";
import { askItems, failureReason, UNREADABLE_REASON } from "./ask-failure";

/** A failed question stays in the Ask list as a card with its reason (owner, 2026-11-29). */
describe("failed questions", () => {
  it("takes the reason from the API's error body, else says the reply could not be read", () => {
    expect(failureReason({ error: { code: "quota", message: "Daily limit reached." } })).toBe(
      "Daily limit reached",
    );
    expect(failureReason(null)).toBe(UNREADABLE_REASON);
    expect(failureReason({ error: { message: "  " } })).toBe(UNREADABLE_REASON);
  });

  it("lists answers and failures together, newest first", () => {
    const answer = { question: "Total revenue?" } as AnswerResponse;
    const items = askItems(
      [{ savedAt: 10, answer }],
      [
        { question: "Broken?", reason: "the request did not reach the server", at: 20 },
        { question: "Older?", reason: "x", at: 5 },
      ],
    );
    expect(items.map((i) => i.kind)).toEqual(["failed", "answer", "failed"]);
    expect(items[0]).toMatchObject({ failed: { question: "Broken?" } });
  });
});
