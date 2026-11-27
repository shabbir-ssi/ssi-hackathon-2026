import { describe, expect, it } from "vitest";
import { redact, streamEvent } from "./step-event";

const event = (data: Record<string, unknown>) => ({
  id: "r:1",
  seq: 1,
  type: "run.step.finished",
  emittedBy: "semantic_typer",
  causationId: null,
  correlationId: "r",
  timestamp: "2026-11-27T12:00:00.000Z",
  version: 1,
  data,
});
const row = (over: Record<string, unknown> = {}) => ({
  model: "claude-haiku",
  tokensIn: 17_000,
  tokensOut: 1_388,
  costUsd: "0.012300",
  ms: 12_300,
  output: null,
  event: event({ ok: true, tier: "fast", attempt: 1, error: null }),
  ...over,
});

describe("streamEvent", () => {
  it("adds a model call's usage and a preview of its output", () => {
    const sent = streamEvent(row({ output: { columns: [{ name: "amount", meaning: "money" }] } }));
    expect(sent.usage).toEqual({
      model: "claude-haiku",
      tokensIn: 17_000,
      tokensOut: 1_388,
      costUsd: 0.0123,
      ms: 12_300,
    });
    expect(sent.output?.truncated).toBe(false);
    expect(JSON.parse(sent.output?.text ?? "")).toEqual({ columns: [{ name: "amount", meaning: "money" }] });
  });

  it("keeps a failed attempt's usage and error, with no output", () => {
    const error = "no JSON object in the reply · reply starts: Sure! (finish: length)";
    const sent = streamEvent(row({ event: event({ ok: false, tier: "fast", attempt: 1, error }) }));
    expect(sent.usage?.tokensIn).toBe(17_000);
    expect(sent.data.error).toBe(error);
    expect(sent).not.toHaveProperty("output");
  });

  it("sends a plain event as it is, without usage", () => {
    const sent = streamEvent(
      row({ model: null, event: { ...event({ tables: 1 }), type: "dataset.profiled" } }),
    );
    expect(sent).not.toHaveProperty("usage");
    expect(sent.data).toEqual({ tables: 1 });
  });

  it("scrubs URLs and credentials from error and reason text", () => {
    const error = "401 from https://gateway.internal/v1/chat?key=x: Bearer abc.def api_key=sk-live-123456789";
    const sent = streamEvent(
      row({ model: null, event: event({ ok: false, error, reason: "see http://x.y" }) }),
    );
    expect(sent.data.error).toBe("401 from [url] [redacted] [redacted]");
    expect(sent.data.reason).toBe("see [url]");
  });
});

describe("redact", () => {
  it("leaves ordinary messages alone and caps the length", () => {
    expect(redact("The operation was aborted due to timeout")).toBe(
      "The operation was aborted due to timeout",
    );
    expect(redact("x".repeat(50), 10)).toBe("x".repeat(10));
  });
});
