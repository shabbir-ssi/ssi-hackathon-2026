import { describe, expect, it } from "vitest";
import { eventDetail } from "./event-detail";
import { attemptPlan, callDetail, nextStep, parseCallError } from "./feed-detail";
import { feedItem } from "./live-feed";
import type { LiveEvent } from "./live-state";

const ev = (type: string, emittedBy: string, data: Record<string, unknown> = {}, extra = {}): LiveEvent => ({
  seq: 1,
  type,
  emittedBy,
  timestamp: "2026-11-27T12:00:00.000Z",
  data,
  ...extra,
});
const haiku = { model: "claude-haiku-4-5", tokensIn: 17_000, tokensOut: 1_388, costUsd: 0.0123, ms: 12_300 };
const preview = { text: '{\n  "columns": []\n}', bytes: 19, truncated: false };

describe("parseCallError", () => {
  it("splits the message, the quoted reply and the finish reason", () => {
    expect(parseCallError("no JSON object in the reply · reply starts: Sure, here (finish: length)")).toEqual(
      {
        message: "no JSON object in the reply",
        reply: "Sure, here",
        finish: "length",
      },
    );
    expect(parseCallError("columns.0.name: Required (finish: stop)")).toEqual({
      message: "columns.0.name: Required",
      finish: "stop",
    });
    expect(parseCallError("The operation was aborted due to timeout")).toEqual({
      message: "The operation was aborted due to timeout",
    });
    expect(parseCallError("").message).toBe("the reply did not match the schema");
  });
});

describe("what happens after a failed attempt", () => {
  it("follows the role's plan: retry, escalate, then stop", () => {
    expect(attemptPlan("semantic_typer")).toEqual(["fast", "fast", "strong"]);
    expect(attemptPlan("cube_architect")).toEqual(["strong", "strong"]);
    expect(nextStep({ agent: "skeptic", tier: "fast", attempt: 1 })).toBe("Retrying on Claude Haiku");
    expect(nextStep({ agent: "skeptic", tier: "fast", attempt: 2 })).toBe("Escalating to Claude Sonnet");
    expect(nextStep({ agent: "skeptic", tier: "strong", attempt: 3 })).toBe(
      "No retries left — the audit stops",
    );
    expect(nextStep({ agent: "cube_architect", tier: "strong", attempt: 1 }, "length")).toBe(
      "Retrying on Claude Sonnet with a longer reply limit",
    );
    expect(nextStep({ agent: "semantic_typer", tier: "strong", attempt: 3 })).toBe(
      "No retries left — the audit goes on without column meanings",
    );
    expect(nextStep({ agent: "skeptic", tier: null })).toBe("Retrying");
  });
});

describe("call detail", () => {
  it("shows a successful call's reply with model, tier, attempt and usage", () => {
    const detail = callDetail({
      agent: "domain_classifier",
      tier: "fast",
      attempt: 1,
      ok: true,
      output: preview,
      ...haiku,
    });
    expect(detail).toEqual({
      tone: "model",
      response: preview,
      facts: [
        ["Model", "Claude Haiku"],
        ["Model id", "claude-haiku-4-5"],
        ["Tier", "fast"],
        ["Attempt", "1 of 3"],
        ["Tokens in", "17,000"],
        ["Tokens out", "1,388"],
        ["Cost", "$0.0123"],
        ["Time", "12.3 s"],
      ],
    });
  });

  it("leaves out what a stored row does not have", () => {
    const detail = callDetail({
      agent: "reporter",
      model: null,
      tier: null,
      ok: true,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
      ms: 0,
    });
    expect(detail.facts.map(([label]) => label)).toEqual(["Tokens in", "Tokens out", "Cost", "Time"]);
    expect(detail).not.toHaveProperty("response");
  });
});

describe("activity rows for model calls", () => {
  it("opens a successful call onto the agent's reply", () => {
    const item = feedItem(
      ev(
        "run.step.finished",
        "domain_classifier",
        { ok: true, tier: "fast", attempt: 1 },
        { usage: haiku, output: preview },
      ),
    );
    expect(item?.text).toBe("Domain classifier · Claude Haiku · 18,388 tokens · $0.0123 · 12.3 s");
    expect(item?.detail).toMatchObject({ tone: "model", response: preview });
  });

  it("shows a failed attempt's usage on its line and its error, reply and next step when opened", () => {
    const error = 'no JSON object in the reply · reply starts: {"columns":[{"na (finish: length)';
    const item = feedItem(
      ev(
        "run.step.finished",
        "semantic_typer",
        { ok: false, tier: "fast", attempt: 1, error },
        { usage: haiku },
      ),
    );
    expect(item).toMatchObject({ icon: "flag", tone: "warn" });
    expect(item?.text).toBe(
      "Semantic typer · Claude Haiku · 18,388 tokens · $0.0123 · 12.3 s · reply cut off — retrying on Claude Haiku with a longer reply limit",
    );
    expect(item?.detail).toMatchObject({
      tone: "warn",
      error: { message: "no JSON object in the reply", reply: '{"columns":[{"na', finish: "length" },
      next: "Retrying on Claude Haiku with a longer reply limit",
    });
    expect(item?.detail?.facts).toContainEqual(["Attempt", "1 of 3"]);
  });

  it("shows a timed-out attempt's exact message and the escalation", () => {
    const timeout = { ...haiku, tokensIn: 0, tokensOut: 0, costUsd: 0, ms: 60_000 };
    const data = { ok: false, tier: "fast", attempt: 2, error: "The operation was aborted due to timeout" };
    const item = feedItem(ev("run.step.finished", "skeptic", data, { usage: timeout }));
    expect(item?.text).toContain("· timed out — escalating to Claude Sonnet");
    expect(item?.detail).toMatchObject({
      error: { message: "The operation was aborted due to timeout" },
      next: "Escalating to Claude Sonnet",
    });
    expect(item?.detail?.error).not.toHaveProperty("finish");
  });

  it("puts the full error of a stopped run behind its line", () => {
    const error = "semantic_typer: The operation was aborted due to timeout";
    const item = feedItem(ev("run.finished", "workflow", { ok: false, error }));
    expect(item?.detail).toMatchObject({ tone: "bad", error: { message: error } });
    expect(item?.detail?.next).toMatch(/^Stopped the audit/);
    expect(feedItem(ev("run.finished", "workflow", { ok: true }))?.detail).toBeNull();
  });
});

describe("activity rows for other events", () => {
  it("lists every reason a cube design was rejected", () => {
    const problems = ["measure amount is not additive over vendor", "grain is not unique"];
    expect(eventDetail(ev("cube.rejected", "cube_builder", { attempt: 1, problems }))).toEqual({
      tone: "warn",
      facts: [["Design attempt", "1"]],
      lists: [{ label: "Why the builder rejected it", items: problems }],
    });
  });

  it("shows a built cube's shape, a plan's specialists and a finding's hits", () => {
    const built = eventDetail(
      ev("cube.built", "cube_builder", { attempt: 2, problems: [], dimensions: 3, measures: 2 }),
    );
    expect(built).toMatchObject({ tone: "good", lists: [] });
    expect(built?.facts).toContainEqual(["Dimensions", "3"]);
    const plan = eventDetail(
      ev("audit.planned", "orchestrator", {
        specialists: ["domain", "integrity"],
        extraCalls: 1,
        checks: 18,
      }),
    );
    expect(plan?.lists).toEqual([{ label: "Specialists", items: ["domain", "integrity"] }]);
    const verified = eventDetail(
      ev("finding.verified", "verifier", { tool: "duplicate_rows", hits: 12, reason: null }),
    );
    expect(verified?.facts).toEqual([
      ["Check", "duplicate_rows"],
      ["Hits when re-run", "12"],
    ]);
    const rejected = eventDetail(
      ev("finding.rejected", "verifier", { tool: "outliers_iqr", hits: 0, reason: "not reproduced" }),
    );
    expect(rejected?.facts).toContainEqual(["Reason", "not reproduced"]);
  });

  it("explains the domain and why column meanings were skipped", () => {
    const domain = eventDetail(
      ev("domain.classified", "domain_classifier", {
        pack: "ap",
        confidence: 0.95,
        askUser: false,
        reasons: ["has vendor and invoice columns"],
        missing: [],
      }),
      { ap: "Accounts payable" },
    );
    expect(domain?.facts[0]).toEqual(["Domain", "Accounts payable"]);
    expect(domain?.lists).toEqual([{ label: "Why", items: ["has vendor and invoice columns"] }]);
    const skipped = eventDetail(
      ev("semantics.skipped", "semantic_typer", { reason: "The operation was aborted due to timeout" }),
    );
    expect(skipped).toMatchObject({
      tone: "warn",
      error: { message: "The operation was aborted due to timeout" },
    });
  });

  it("opens a paused run's line to the guess, its reasons and every domain ranked by column match", () => {
    const detail = eventDetail(
      ev("domain.needs_choice", "workflow", {
        suggested: "projects",
        suggestedLabel: "Projects & timesheets",
        confidence: 0.55,
        reasons: ["has hours"],
        missing: [],
        options: [
          { id: "projects", label: "Projects & timesheets", signal: 0.62, missing: [], runnable: true },
          { id: "hr", label: "HR", signal: 0.2, missing: ["Employee ID", "Hire date"], runnable: false },
          { id: "generic", label: "Generic", signal: 0, missing: [], runnable: true },
        ],
        spentUsd: 0.0051,
      }),
    );
    expect(detail?.facts).toEqual([
      ["Best guess", "Projects & timesheets"],
      ["Confidence", "55%"],
      ["Spent so far", "$0.0051"],
    ]);
    expect(detail?.lists).toEqual([
      { label: "Why", items: ["has hours"] },
      {
        label: "Domains by column match",
        items: [
          "Projects & timesheets — 62% column match",
          "HR — 20% column match · needs Employee ID, Hire date",
          "Generic — fits any table",
        ],
      },
    ]);
    expect(eventDetail(ev("domain.needs_choice", "workflow", {}))).toBeNull();
  });

  it("has no detail for events whose line says it all", () => {
    expect(eventDetail(ev("domain.overridden", "user", { pack: "hr" }))).toBeNull();
    expect(eventDetail(ev("made.up", "x"))).toBeNull();
  });
});
