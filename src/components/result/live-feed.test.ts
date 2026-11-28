import { describe, expect, it } from "vitest";
import { clock, feedItem, modelName, nowSentence, stageModel } from "./live-feed";
import { applyEvent, initialState, STAGES, type LiveEvent } from "./live-state";

const ev = (type: string, emittedBy: string, data: Record<string, unknown> = {}, extra = {}): LiveEvent => ({
  seq: 1,
  type,
  emittedBy,
  timestamp: "2026-11-27T12:00:00.000Z",
  data,
  ...extra,
});
const text = (e: LiveEvent, labels?: Record<string, string>) => feedItem(e, labels)?.text;
const stage = (id: string) => {
  const found = STAGES.find((s) => s.id === id);
  if (!found) throw new Error(id);
  return found;
};

describe("feed lines", () => {
  it("describes a model call with its model, tokens, cost and time", () => {
    const usage = { model: "claude-haiku", tokensIn: 1000, tokensOut: 240, costUsd: 0.0002, ms: 1800 };
    const item = feedItem(ev("run.step.finished", "semantic_typer", { ok: true }, { usage }));
    expect(item).toMatchObject({ icon: "call", tone: "model" });
    expect(item?.text).toBe("Semantic typer · Claude Haiku · 1,240 tokens · $0.0002 · 1.8 s");
  });

  it("describes a failed call as a retry and a call without usage plainly", () => {
    expect(text(ev("run.step.finished", "skeptic", { ok: false }))).toBe(
      "Skeptic · reply not valid — retrying",
    );
    expect(text(ev("run.step.finished", "reporter", { ok: true }))).toBe("Reporter replied");
  });

  it("names the domain from the pack labels, with its confidence", () => {
    const e = ev("domain.classified", "domain_classifier", { pack: "ap", confidence: 0.951 });
    expect(text(e, { ap: "Accounts payable" })).toBe("Domain: Accounts payable (0.95)");
    expect(text(ev("domain.overridden", "user", { pack: "hr" }), { hr: "HR" })).toBe("Domain set by you: HR");
    expect(text(ev("domain.classified", "domain_classifier", { pack: "payroll_run", confidence: 1 }))).toBe(
      "Domain: Payroll run (1.00)",
    );
  });

  it("names the best guess of an unsure domain, pauses, and gives the paused run's end no line", () => {
    const unsure = { pack: "generic", suggested: "projects", confidence: 0.4, askUser: true };
    expect(text(ev("domain.classified", "domain_classifier", unsure), { projects: "Projects" })).toBe(
      "Domain unclear — best guess Projects (0.40)",
    );
    expect(feedItem(ev("domain.needs_choice", "workflow", { suggested: "projects" }))).toMatchObject({
      icon: "pause",
      tone: "warn",
      text: "Paused: choose the kind of data to continue",
    });
    expect(feedItem(ev("run.finished", "workflow", { ok: true, needsDomain: true }))).toBeNull();
  });

  it("describes the profile and the cube", () => {
    expect(text(ev("dataset.profiled", "profiler", { tables: 2, cardTokens: 1200, withheld: 1 }))).toBe(
      "Profiled 2 tables — data card 1,200 tokens, 1 column withheld",
    );
    expect(text(ev("cube.built", "cube_builder", { attempt: 1, dimensions: 3, measures: 1 }))).toBe(
      "Cube built and tied out — 3 dimensions, 1 measure",
    );
    expect(text(ev("cube.built", "cube_builder", { attempt: 1 }))).toBe("Cube built and tied out");
    expect(text(ev("cube.rejected", "cube_builder", { attempt: 2, problems: ["bad grain", "x"] }))).toBe(
      "Cube design 2 rejected — bad grain (+1 more)",
    );
  });

  it("describes the plan with or without the check count", () => {
    const data = { specialists: ["domain", "integrity", "statistics"], extraCalls: 2 };
    expect(text(ev("audit.planned", "orchestrator", { ...data, checks: 18, flagged: 5 }))).toBe(
      "Planned and ran 18 checks for 3 specialists · 5 flagged",
    );
    expect(text(ev("audit.planned", "orchestrator", data))).toBe("Plan ready for 3 specialists");
  });

  it("describes proposed, verified and rejected findings", () => {
    expect(
      text(ev("finding.proposed", "domain specialist", { kind: "error", title: "Duplicate payments" })),
    ).toBe("Proposed by the domain specialist: Duplicate payments");
    expect(text(ev("finding.verified", "verifier", { title: "Duplicate payments", hits: 1 }))).toBe(
      "Verified: Duplicate payments (1 hit)",
    );
    expect(text(ev("finding.rejected", "verifier", { tool: "outliers_iqr", reason: "not reproduced" }))).toBe(
      "Rejected: Outliers iqr — not reproduced",
    );
  });

  it("describes grounding and the end of the run", () => {
    expect(text(ev("report.grounded", "grounding", { ok: true, numbers: 4, traced: 4, round: 0 }))).toBe(
      "Summary checked — 4 of 4 numbers traced to code",
    );
    expect(text(ev("report.grounded", "grounding", { ok: false, numbers: 4, traced: 3, round: 0 }))).toBe(
      "1 number in the summary could not be traced — asking for a rewrite",
    );
    expect(text(ev("report.grounded", "grounding", { ok: false, numbers: 4, traced: 2, round: 1 }))).toBe(
      "2 numbers in the summary could not be traced — summary withheld",
    );
    expect(feedItem(ev("run.finished", "workflow", { ok: true }))).toMatchObject({ tone: "good" });
    expect(text(ev("run.finished", "workflow", { ok: false, error: "the dataset has no tables" }))).toBe(
      "Audit stopped: the dataset has no tables",
    );
    expect(text(ev("run.finished", "workflow", { ok: false, error: "request timed out" }))).toBe(
      "Audit stopped: A model took too long to reply.",
    );
  });

  it("says when column meanings were skipped", () => {
    expect(feedItem(ev("semantics.skipped", "semantic_typer", { reason: "no usable reply" }))).toMatchObject({
      tone: "warn",
      text: "Column meanings skipped — the audit continues on the column types",
    });
  });

  it("shows nothing for event types it does not know", () => {
    expect(feedItem(ev("question.received", "user"))).toBeNull();
    expect(feedItem(ev("made.up", "x"))).toBeNull();
  });
});

describe("now sentence and models", () => {
  it("turns model ids into family names", () => {
    expect(modelName("claude-sonnet-5-5")).toBe("Claude Sonnet");
    expect(modelName("us.anthropic.claude-haiku-4-5")).toBe("Claude Haiku");
    expect(modelName("gpt-x")).toBe("gpt-x");
  });

  it("uses the tier's family until a call reports the real model", () => {
    const state = initialState();
    expect(stageModel(stage("cube_architect"), state)).toBe("Claude Sonnet");
    expect(stageModel(stage("profile"), state)).toBeNull();
    const usage = { model: "claude-opus-5", tokensIn: 1, tokensOut: 1, costUsd: 0, ms: 1 };
    const after = applyEvent(state, ev("run.step.finished", "cube_architect", { ok: true }, { usage }));
    expect(stageModel(stage("cube_architect"), after)).toBe("Claude Opus");
  });

  it("says who is doing what", () => {
    const state = initialState();
    expect(nowSentence(stage("cube_architect"), state)).toBe(
      "Cube architect (Claude Sonnet) is designing the data cube",
    );
    expect(nowSentence(stage("verifier"), state)).toBe(
      "Verifier is re-running each proposed finding to verify it",
    );
  });

  it("formats the clock as m:ss and never goes negative", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(65_400)).toBe("1:05");
    expect(clock(-5)).toBe("0:00");
  });
});
