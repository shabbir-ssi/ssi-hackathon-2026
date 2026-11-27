import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NODES } from "@/server/workflows/graph";
import { auditFlow, flowSummary, reviewCounts, shortLabel } from "./flow-data";
import type { ResultData, StepRow } from "./types";

const sample = JSON.parse(
  readFileSync(join(process.cwd(), "samples", "ap-invoices", "result.json"), "utf8"),
) as ResultData;
if (!sample.audit) throw new Error("the ap-invoices sample has no audit");
const audit = sample.audit;

const step = (agent: string, over: Partial<StepRow> = {}): StepRow => ({
  agent,
  model: "m-fast",
  tier: "fast",
  tokensIn: 10,
  tokensOut: 5,
  costUsd: 0.001,
  ms: 100,
  type: "run.step.finished",
  ok: true,
  ...over,
});

describe("auditFlow", () => {
  it("follows graph.ts order for the audit flow only", () => {
    const ids = auditFlow(sample.steps, audit).map((n) => n.id);
    expect(ids).toEqual(NODES.filter((n) => n.flow === "audit").map((n) => n.id));
    expect(ids).not.toContain("question_guard");
  });

  it("sums every model call of an agent, including several rows for one agent", () => {
    const specialist = auditFlow(sample.steps, audit).find((n) => n.id === "specialist");
    if (!specialist) throw new Error("no specialist node");
    const rows = sample.steps.filter((s) => s.agent === "specialist");
    expect(specialist.calls).toBe(rows.length);
    expect(specialist.ms).toBe(rows.reduce((n, s) => n + s.ms, 0));
    expect(specialist.tokens).toBe(rows.reduce((n, s) => n + s.tokensIn + s.tokensOut, 0));
    expect(specialist.costUsd).toBeCloseTo(
      rows.reduce((n, s) => n + s.costUsd, 0),
      10,
    );
    expect(specialist.state).toBe("ok");
  });

  it("fills code facts from the audit", () => {
    const byId = new Map(auditFlow(sample.steps, audit).map((n) => [n.id, n]));
    expect(byId.get("parse")?.fact).toBe("482 rows");
    expect(byId.get("parse")?.detail).toBe("482 rows read in the browser");
    expect(byId.get("skeptic")?.detail).toBe("1 rejected, 1 lowered");
    expect(byId.get("profile")?.fact).toBe("8 columns");
    expect(byId.get("cube_builder")?.fact).toBe("Ties out");
    expect(byId.get("tools")?.fact).toBe("6 flagged");
    expect(byId.get("tools")?.detail).toBe("6 of 18 checks flagged");
    expect(byId.get("grounding")?.fact).toBe("10/10 traced");
    expect(byId.get("parse")?.calls).toBe(0);
  });

  it("flags a retry, a failure, an escalation and a skipped agent", () => {
    const steps = [
      step("semantic_typer", { ok: false }),
      step("semantic_typer"),
      step("domain_classifier", { ok: false }),
      step("cube_architect", { tier: "fast" }),
    ];
    const byId = new Map(auditFlow(steps, audit).map((n) => [n.id, n]));
    expect(byId.get("semantic_typer")).toMatchObject({ state: "retried", calls: 2, failures: 1 });
    expect(byId.get("domain_classifier")?.state).toBe("failed");
    expect(byId.get("cube_architect")).toMatchObject({ state: "ok", escalated: true });
    expect(byId.get("skeptic")?.state).toBe("skipped");
  });

  it("ignores rows that were not model calls", () => {
    const steps = [step("orchestrator", { model: null, costUsd: 0, ms: 0 })];
    expect(auditFlow(steps, audit).find((n) => n.id === "orchestrator")?.calls).toBe(0);
  });

  it("marks a cube that needed a second design, and one that failed", () => {
    const retried = {
      ...audit,
      cube: { ...audit.cube, attempts: [...audit.cube.attempts, ...audit.cube.attempts] },
    };
    expect(auditFlow([], retried).find((n) => n.id === "cube_builder")?.state).toBe("retried");
    const failed = { ...audit, cube: { ...audit.cube, status: "failed" as const } };
    expect(auditFlow([], failed).find((n) => n.id === "cube_builder")).toMatchObject({
      state: "failed",
      fact: "Did not tie out",
    });
  });
});

describe("reviewCounts", () => {
  it("splits rejections between the verifier and the skeptic", () => {
    expect(reviewCounts(audit)).toEqual({
      proposed: 6,
      proposedByAgents: 6,
      proven: 3,
      verifierRejected: 2,
      skepticRejected: 1,
      lowered: 1,
    });
  });
});

describe("labels and summary", () => {
  it("drops the parenthetical from long graph labels", () => {
    expect(shortLabel("Specialists (domain, integrity, formula, statistics)")).toBe("Specialists");
    expect(shortLabel("Parse + safety (browser)")).toBe("Parse + safety");
    expect(shortLabel("Verifier")).toBe("Verifier");
  });

  it("summarises the flow for screen readers", () => {
    const nodes = auditFlow(sample.steps, audit);
    expect(flowSummary(nodes)).toBe(
      "How this audit ran, 13 steps in order: 7 by AI agents, 6 by tested code. Every step succeeded.",
    );
    const flagged = auditFlow([step("semantic_typer", { ok: false }), step("semantic_typer")], audit);
    expect(flowSummary(flagged)).toContain("Semantic typer retried");
  });
});
