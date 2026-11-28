import { describe, expect, it } from "vitest";
import { system1Facts } from "./badges";
import { skepticLine } from "./skeptic-view";
import { bandCounts, callCounts, callSteps, costByAgent, groupSteps } from "./step-groups";
import { stepName } from "./step-names";
import { claimCheckLine, columnReadings, firstPick, injectionScreen, withSubjects } from "./system1-view";
import { usd, type StepRow } from "./types";
import type { Finding } from "@/engine/verify/findings";

const row = (agent: string, extra: Partial<StepRow> = {}): StepRow => ({
  agent,
  model: agent.startsWith("system1") ? "jev-1" : "claude-haiku",
  tier: agent.startsWith("system1") ? null : "fast",
  tokensIn: 100,
  tokensOut: agent.startsWith("system1") ? 0 : 50,
  costUsd: agent.startsWith("system1") ? 0.00004 : 0.001,
  ms: 300,
  type: agent.startsWith("system1") ? "system1.judged" : "run.step.finished",
  ok: true,
  ...extra,
});

const j = (job: string, subject: string, answer: string | boolean, extra: object = {}) => ({
  job: job as "column",
  subject,
  answer,
  probability: 0.9,
  band: "act" as const,
  source: "jev" as const,
  ms: 300,
  ...extra,
});

describe("friendly step names", () => {
  it("names System 1 requests by kind and column, and Claude roles in words", () => {
    expect(stepName("system1:domain")).toBe("Jev · domain pick");
    expect(stepName("system1:column", "posted_by")).toBe("Jev · column reading: posted_by");
    expect(stepName("system1:claim", "sentence-3")).toBe("Jev · claim check");
    expect(stepName("system1:applicability", "f7")).toBe("Jev · check applies?");
    expect(stepName("system1:route", "question")).toBe("Jev · question route");
    expect(stepName("typed_judge")).toBe("Typed judge (Claude)");
    expect(stepName("specialist")).toBe("Interpreter");
  });
});

describe("the Agents panel's list", () => {
  it("lists only calls, folds a fallback's reason into its request and drops the first-pick summary", () => {
    const steps = [
      row("system1", { model: null, type: "domain.classified", tokensIn: 0, costUsd: 0, ms: 0 }),
      row("system1:column", { model: null, type: "system1.fallback", subject: "a", trigger: "review_band" }),
      row("system1:column", { subject: "a", byClaude: true, band: "review" }),
      row("profiler", { model: null, type: "dataset.profiled" }),
      row("typed_judge"),
    ];
    const calls = callSteps(steps);
    expect(calls.map((s) => s.agent)).toEqual(["system1:column", "typed_judge"]);
    expect(calls[0]?.trigger).toBe("review_band");
  });

  it("groups consecutive requests of one kind and counts their bands", () => {
    const calls = [
      row("system1:column", { band: "act" }),
      row("system1:column", { band: "review" }),
      row("ai_analyst", { tier: "strong" }),
      row("system1:claim", { band: "act" }),
    ];
    const items = groupSteps(calls);
    expect(items.map((i) => i.kind)).toEqual(["group", "step", "step"]);
    const group = items[0];
    expect(group?.kind === "group" ? bandCounts(group.steps) : []).toEqual([
      ["act", 1],
      ["review", 1],
    ]);
  });

  it("counts Claude calls apart from Jev requests and sums Jev's cost as one agent", () => {
    const calls = [row("system1:column"), row("system1:claim"), row("skeptic"), row("skeptic")];
    expect(callCounts(calls)).toMatchObject({ claude: 2, jev: 2 });
    expect(callCounts(calls).jevCostUsd).toBeCloseTo(0.00008, 8);
    expect(costByAgent(calls).map((c) => c.label)).toEqual(["Skeptic", "Jev (System 1)"]);
  });

  it("never prints a tiny cost as $0.0000", () => {
    expect(usd(0.00004)).toBe("< $0.0001");
    expect(usd(0)).toBe("$0.0000");
    expect(usd(0.0021)).toBe("$0.0021");
  });
});

describe("System 1 facts on the result screen", () => {
  const judgements = [
    j("domain", "gl", "ledger"),
    j("column", "posted_by.measures", "category"),
    j("column", "posted_by.role", "user", { band: "review", source: "claude", ms: 2000 }),
    j("column", "posted_by.entity_id", false),
    j("injection", "posted_by", false),
    j("column", "entry.measures", "id"),
    j("column", "entry.entity_id", true),
    j("injection", "entry", true),
    j("claim", "sentence-1", true),
    j("claim", "sentence-1", true, { source: "claude", ms: 2000 }),
    j("claim", "sentence-2", true),
  ];

  it("gives a step its band from all its readings: Claude answering makes it review", () => {
    expect(system1Facts({ judgements: [{ band: "act", source: "claude" }] }).band).toBe("review");
    expect(system1Facts({ judgements: [{ band: "act" }, { band: "hand_off" }] }).band).toBe("hand_off");
    expect(system1Facts({ subject: "amount", trigger: "timeout" })).toMatchObject({
      subject: "amount",
      trigger: "timeout",
    });
  });

  it("fills the subjects of stored steps from the judgements, by kind and time", () => {
    const steps = withSubjects(
      [row("system1:domain"), row("system1:column"), row("system1:column")],
      judgements,
    );
    expect(steps.map((s) => s.subject)).toEqual(["gl", "posted_by", "entry"]);
    expect(steps[1]).toMatchObject({ band: "review", byClaude: true });
  });

  it("reads each column, the first pick, the injection screen and the final claim check", () => {
    const readings = columnReadings(judgements);
    expect(readings.get("entry")).toMatchObject({ measures: "id", general: ["entity id"], band: "act" });
    expect(readings.get("posted_by")).toMatchObject({ role: "user", band: "review", byClaude: true });
    expect(firstPick(judgements)).toEqual({ pack: "ledger", band: "act", source: "jev" });
    expect(injectionScreen(judgements)).toEqual({ screened: 2, withheld: ["entry"] });
    expect(claimCheckLine(judgements, 0)).toBe(
      "Claim check (System 1): 2 sentences read against code's facts · 1 answered by Claude · none flagged.",
    );
  });
});

describe("the Skeptic's line", () => {
  it("counts votes, the Sonnet tie-break, and what it lowered or rejected", () => {
    const f = (status: Finding["status"], reason?: string) => ({ status, reason }) as Finding;
    const findings = [f("proven", "skeptic lowered it: normal"), f("rejected", "skeptic: weak"), f("proven")];
    const steps = [row("skeptic"), row("skeptic"), row("skeptic"), row("skeptic", { tier: "strong" })];
    expect(skepticLine(findings, steps)).toBe(
      "Skeptic (Claude) challenged code's findings: 3 Haiku votes and a Sonnet tie-break · kept the rest · lowered 1 · rejected 1.",
    );
  });
});
