import { describe, expect, it } from "vitest";
import type { DomainQuestion } from "@/server/workflows/domain";
import {
  activeIndex,
  applyEvent,
  asQuestion,
  initialState,
  STAGES,
  stageStatuses,
  withFailure,
  withPause,
  type LiveEvent,
} from "./live-state";

let seq = 0;
const at = (s: number) => new Date(Date.UTC(2026, 10, 27, 12, 0, s)).toISOString();
const ev = (type: string, emittedBy: string, data: Record<string, unknown> = {}, extra = {}): LiveEvent => {
  seq += 1;
  return { seq, type, emittedBy, timestamp: at(seq), data, ...extra };
};
const call = (role: string, ok = true, usage = true) =>
  ev(
    "run.step.finished",
    role,
    { ok, tier: "fast" },
    usage
      ? { usage: { model: "claude-haiku", tokensIn: 1000, tokensOut: 240, costUsd: 0.0002, ms: 1800 } }
      : {},
  );
const run = (events: LiveEvent[]) => events.reduce(applyEvent, initialState());
const statusOf = (state: ReturnType<typeof run>, id: string) =>
  stageStatuses(state)[STAGES.findIndex((s) => s.id === id)];
const running = (state: ReturnType<typeof run>) => STAGES[activeIndex(state)]?.id ?? null;

const happyPath = () => [
  call("semantic_typer"),
  ev("dataset.profiled", "profiler", { tables: 1, cardTokens: 900, withheld: 0 }),
  call("domain_classifier"),
  ev("domain.classified", "domain_classifier", { pack: "ap", confidence: 0.95 }),
  call("cube_architect"),
  ev("cube.built", "cube_builder", { attempt: 1, problems: [], dimensions: 3, measures: 2 }),
  // Amendment A1: code plans and runs every check (no orchestrator), and the AI analyst reads the file.
  ev("audit.planned", "tools", { specialists: ["domain", "integrity"], extraCalls: 0, checks: 18 }),
  call("ai_analyst"),
  ev("finding.verified", "verifier", {
    id: "f1",
    tool: "duplicate_rows",
    title: "Duplicate payments",
    hits: 1,
  }),
  ev("finding.rejected", "verifier", {
    id: "f2",
    tool: "outliers",
    title: "Outliers",
    reason: "not reproduced",
  }),
  // The specialists now interpret verified findings; they no longer propose any.
  call("specialist"),
  call("specialist"),
  call("skeptic"),
  call("reporter"),
  ev("report.grounded", "grounding", { ok: true, numbers: 3, traced: 3, round: 0 }),
];

describe("live state", () => {
  it("starts with parsing done and the semantic typer running", () => {
    const state = initialState();
    expect(statusOf(state, "parse")).toBe("done");
    expect(running(state)).toBe("semantic_typer");
    expect(stageStatuses(state).filter((s) => s === "pending")).toHaveLength(STAGES.length - 2);
  });

  it("moves the running stage forward as each stage completes", () => {
    const events = happyPath();
    const expected = [
      "profile",
      "domain_classifier",
      "cube_architect",
      "cube_architect",
      "cube_builder",
      "tools",
      "ai_analyst",
      "verifier",
      "specialist",
      "specialist",
      "specialist",
      "specialist",
      "reporter",
      "grounding",
      null,
    ];
    let state = initialState();
    events.forEach((e, i) => {
      state = applyEvent(state, e);
      expect(running(state), e.type).toBe(expected[i]);
    });
  });

  it("marks every stage done once the run finishes", () => {
    const state = run([...happyPath(), ev("run.finished", "workflow", { ok: true })]);
    expect(state.outcome.kind).toBe("done");
    expect(new Set(stageStatuses(state))).toEqual(new Set(["done"]));
  });

  it("counts model calls, tokens, cost, findings and checks", () => {
    const { counters } = run(happyPath());
    expect(counters).toMatchObject({ calls: 8, tokens: 8 * 1240, proposed: 0, verified: 1, rejected: 1 });
    expect(counters.costUsd).toBeCloseTo(0.0016, 10);
    expect(counters).toMatchObject({ checks: 18, specialists: 2 });
  });

  it("flags a schema retry on the agent and still completes it on the next good reply", () => {
    const state = run([call("semantic_typer", false), call("semantic_typer")]);
    expect(statusOf(state, "semantic_typer")).toBe("retried");
    expect(running(state)).toBe("profile");
  });

  it("does not finish a stage on a failed call", () => {
    const state = run([call("semantic_typer", false)]);
    expect(statusOf(state, "semantic_typer")).toBe("running");
  });

  it("marks the cube retried after a rejected design, and failed if the run moves on without one", () => {
    const retried = run([
      call("cube_architect"),
      ev("cube.rejected", "cube_builder", { attempt: 1, problems: ["grain"] }),
      call("cube_architect"),
      ev("cube.built", "cube_builder", { attempt: 2, problems: [] }),
    ]);
    expect(statusOf(retried, "cube_architect")).toBe("retried");
    expect(statusOf(retried, "cube_builder")).toBe("retried");
    const failed = run([
      call("cube_architect"),
      ev("cube.rejected", "cube_builder", { attempt: 1, problems: ["grain"] }),
      call("ai_analyst"),
    ]);
    expect(statusOf(failed, "cube_builder")).toBe("failed");
    expect(failed.facts.cube_builder).toBe("1 rejected");
  });

  it("shows agents that were never called as skipped", () => {
    const state = run([
      call("semantic_typer"),
      ev("dataset.profiled", "profiler", { tables: 1 }),
      ev("domain.overridden", "user", { pack: "hr" }),
      call("cube_architect"),
      ev("cube.built", "cube_builder", { attempt: 1, problems: [] }),
      call("orchestrator"),
      ev("audit.planned", "orchestrator", { specialists: ["domain"], extraCalls: 0, checks: 4 }),
      call("reporter"),
    ]);
    expect(statusOf(state, "domain_classifier")).toBe("skipped");
    expect(statusOf(state, "specialist")).toBe("skipped");
    expect(statusOf(state, "verifier")).toBe("done");
    expect(statusOf(state, "skeptic")).toBe("skipped");
    expect(running(state)).toBe("grounding");
  });

  it("sends the run back to the reporter when the first draft has untraced numbers", () => {
    const first = run([
      ...happyPath().slice(0, -1),
      ev("report.grounded", "grounding", { ok: false, numbers: 3, traced: 2, round: 0 }),
    ]);
    expect(running(first)).toBe("reporter");
    const second = [
      call("reporter"),
      ev("report.grounded", "grounding", { ok: true, numbers: 2, traced: 2, round: 1 }),
    ];
    const done = second.reduce(applyEvent, first);
    expect(running(done)).toBeNull();
    expect(statusOf(done, "reporter")).toBe("retried");
    expect(statusOf(done, "grounding")).toBe("retried");
    expect(done.facts.grounding).toBe("2/2 traced");
  });

  it("marks the running stage failed and keeps the message when the run fails", () => {
    const state = run([
      call("semantic_typer"),
      ev("dataset.profiled", "profiler", { tables: 1 }),
      ev("run.finished", "workflow", { ok: false, error: "budget exhausted" }),
    ]);
    expect(state.outcome).toEqual({ kind: "failed", at: expect.any(String), message: "budget exhausted" });
    expect(statusOf(state, "domain_classifier")).toBe("failed");
    expect(statusOf(state, "cube_architect")).toBe("pending");
    expect(running(state)).toBeNull();
  });

  it("falls back to a generic message when a failure has none", () => {
    const state = run([ev("run.finished", "workflow", { ok: false })]);
    expect(state.outcome).toMatchObject({ kind: "failed", message: "the audit failed" });
    expect(statusOf(state, "semantic_typer")).toBe("failed");
  });

  it("ignores replayed events after a reconnect", () => {
    const events = happyPath().slice(0, 3);
    const once = run(events);
    const again = events.reduce(applyEvent, once);
    expect(again).toBe(once);
    expect(again.counters.calls).toBe(2);
  });

  it("ignores unknown event types but remembers their sequence", () => {
    const state = run([ev("something.new", "x", { ok: true }), ev("question.received", "user")]);
    expect(state.counters.calls).toBe(0);
    expect(running(state)).toBe("semantic_typer");
    expect(state.lastSeq).toBe(seq);
  });

  it("ignores events after the run has ended", () => {
    const state = run([ev("run.finished", "workflow", { ok: true }), call("reporter")]);
    expect(state.counters.calls).toBe(0);
  });

  it("starts the stage clock at the event that made the stage current", () => {
    const events = [
      call("semantic_typer"),
      ev("dataset.profiled", "profiler", { tables: 1 }),
      call("specialist"),
    ];
    const state = run(events.slice(0, 2));
    expect(state.activeSince).toBe(events[1]?.timestamp);
    const later = run(events);
    expect(later.activeSince).toBe(events[2]?.timestamp);
  });

  it("counts calls without usage but adds no tokens", () => {
    const state = run([call("semantic_typer", true, false)]);
    expect(state.counters).toMatchObject({ calls: 1, tokens: 0, costUsd: 0 });
  });

  it("shows a semantic typer that gave up as bypassed, and moves on", () => {
    const state = run([
      call("semantic_typer", false),
      call("semantic_typer", false),
      ev("semantics.skipped", "semantic_typer", { reason: "no usable reply" }),
    ]);
    expect(statusOf(state, "semantic_typer")).toBe("bypassed");
    expect(running(state)).toBe("profile");
    const later = run([ev("semantics.skipped", "semantic_typer"), ev("dataset.profiled", "profiler")]);
    expect(statusOf(later, "semantic_typer")).toBe("bypassed");
  });

  it("applies a failure the server already knows when the stream did not deliver it", () => {
    const partial = run([call("semantic_typer"), ev("dataset.profiled", "profiler", { tables: 1 })]);
    const shown = withFailure(partial, "budget exhausted", at(99));
    expect(shown.outcome).toEqual({ kind: "failed", at: at(99), message: "budget exhausted" });
    expect(statusOf(shown, "domain_classifier")).toBe("failed");
    expect(withFailure(partial, undefined, at(99))).toBe(partial);
    const ended = run([ev("run.finished", "workflow", { ok: false, error: "first" })]);
    expect(withFailure(ended, "second", at(99))).toBe(ended);
  });
});

describe("a run paused for the user's choice of domain (§9 #38)", () => {
  const question: DomainQuestion = {
    suggested: "projects",
    suggestedLabel: "Projects & timesheets",
    confidence: 0.4,
    reasons: ["has project and hours columns"],
    missing: [],
    options: [{ id: "projects", label: "Projects & timesheets", signal: 0.6, missing: [], runnable: true }],
    spentUsd: 0.0051,
  };
  const upToClassifier = () => [
    call("semantic_typer"),
    ev("dataset.profiled", "profiler", { tables: 1 }),
    call("domain_classifier"),
    ev("domain.classified", "domain_classifier", { pack: "generic", askUser: true }),
  ];

  it("pauses with the question, keeps earlier stages done and every later stage waiting", () => {
    const before = upToClassifier();
    const pausing = ev("domain.needs_choice", "workflow", { ...question });
    const state = run([...before, pausing, ev("run.finished", "workflow", { ok: true, needsDomain: true })]);
    expect(state.outcome).toEqual({ kind: "paused", at: pausing.timestamp });
    expect(state.question).toEqual(question);
    expect(activeIndex(state)).toBe(-1);
    expect(statusOf(state, "domain_classifier")).toBe("done");
    expect(statusOf(state, "profile")).toBe("done");
    const after = stageStatuses(state).slice(STAGES.findIndex((s) => s.id === "cube_architect"));
    expect(after.every((s) => s === "waiting")).toBe(true);
  });

  it("pauses on run.finished with needsDomain even if the question event was missed", () => {
    const state = run([...upToClassifier(), ev("run.finished", "workflow", { ok: true, needsDomain: true })]);
    expect(state.outcome.kind).toBe("paused");
    expect(state.question).toBeNull();
  });

  it("applies a pause the server already knows, and leaves an ended run alone", () => {
    const partial = run(upToClassifier());
    const shown = withPause(partial, question, at(99));
    expect(shown.outcome).toEqual({ kind: "paused", at: at(99) });
    expect(shown.question?.suggested).toBe("projects");
    expect(withPause(partial, undefined, at(99))).toBe(partial);
    const done = run([ev("run.finished", "workflow", { ok: true })]);
    expect(withPause(done, question, at(99))).toBe(done);
  });

  it("ignores a needs_choice event whose data is not a question, but still pauses", () => {
    const state = run([ev("domain.needs_choice", "workflow", { suggested: 3 })]);
    expect(asQuestion({ suggested: 3 })).toBeNull();
    expect(state.question).toBeNull();
    expect(state.outcome.kind).toBe("paused");
  });
});
