import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { BudgetError } from "@/lib/errors";
import { auditReplies, SALES_CUBE } from "../../../evals/harness/audit-replies";
import { CutOff, recordedModels } from "../../../evals/harness/recorded";
import { TYPED_JUDGE_TASK } from "../../../evals/harness/typed-judge";
import { budgetState, reserve } from "../budget/budget";
import { CAPS } from "../budget/run-budget";
import type { Db } from "../db/client";
import { listSteps } from "../db/queries/events";
import { listCubes, listFindings } from "../db/queries/results";
import { createRun, getRun } from "../db/queries/runs";
import { insertUpload } from "../db/queries/uploads";
import { resetTables, testDb } from "../db/test-db";
import { attemptCounter, executeAudit, type AuditResult } from "./audit";
import { ANALYST_UNAVAILABLE } from "./audit-ai";

let database: Db;
beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => resetTables(database));

async function upload(file: string): Promise<string> {
  const bytes = readFileSync(join(process.cwd(), "samples", "sources", file));
  const dataset = await parseFile(new Uint8Array(bytes), file);
  const { base64 } = await encodeDataset(dataset);
  const { id } = await insertUpload(database, {
    fileName: file,
    sha256: dataset.sha256,
    format: "csv",
    gz: Buffer.from(base64, "base64"),
  });
  return id;
}

describe("audit workflow on recorded agents", () => {
  it("proves the planted negative quantity, grounds the report, records every call and settles the budget", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const models = recordedModels(auditReplies({ pack: "sales-orders", cube: SALES_CUBE }));
    await executeAudit(database, runId, models);

    const run = await getRun(database, runId);
    const report = run.report as AuditResult;
    expect(run.status).toBe("done");
    expect(report.domain).toMatchObject({ pack: "sales-orders" });
    expect(report.cube.status).toBe("built");
    const negative = report.findings.find((f) => f.title.startsWith("Negative quantities"));
    expect(negative).toMatchObject({ status: "proven", mark: "verified", hits: 1 });
    expect(report.report.ok).toBe(true);
    expect(report.report.headline).toMatch(/^\d+ findings need attention\.$/);

    const steps = await listSteps(database, runId);
    const calls = steps.filter((s) => s.model);
    expect(calls.length).toBe(models.turns.length);
    // Each successful call keeps the agent's validated output, and is numbered as a first attempt.
    expect(calls.every((s) => s.output !== null)).toBe(true);
    expect(calls.map((s) => (s.event as { data: { attempt?: number } }).data.attempt)).toEqual(
      calls.map(() => 1),
    );
    expect(Number(run.costUsd)).toBeCloseTo(
      calls.reduce((n, s) => n + Number(s.costUsd), 0),
      6,
    );
    expect((steps.at(-1)?.event as { type: string }).type).toBe("run.finished");

    expect((await listFindings(database, runId)).length).toBe(report.findings.length);
    // The recorded design has no date dimension, so code adds the set's time cube beside it.
    const stored = await listCubes(database, uploadId);
    expect(stored.map((c) => c.definition.name).sort()).toEqual(["by_time", "cube_1"]);
    expect(report.cubes?.built.map((c) => c.definition.name)).toEqual(["cube_1", "by_time"]);
    const budget = await budgetState(database);
    expect(budget.reserved).toBe(0);
    expect(budget.spent).toBeCloseTo(Number(run.costUsd), 6);
  });

  it("hands an unanswered first pick to the analyst when the typed judge's replies are always cut off", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const replies = auditReplies({ pack: "sales-orders", cube: SALES_CUBE });
    const models = recordedModels((turn) =>
      turn.system.includes(TYPED_JUDGE_TASK) ? new CutOff('{"items":[{"id"') : replies(turn),
    );
    await executeAudit(database, runId, models);

    const run = await getRun(database, runId);
    expect(run.status).toBe("done");
    const report = run.report as AuditResult;
    expect(report.domainVerdict).toMatchObject({
      pack: "sales-orders",
      firstPick: "generic",
      corrected: true,
    });
    const domain = report.system1?.find((j) => j.job === "domain");
    expect(domain).toMatchObject({ band: "hand_off", resolvedBy: "ai_analyst", probability: 0 });
    const steps = await listSteps(database, runId);
    const judge = steps.filter((s) => s.agent === "typed_judge" && s.model);
    const data = judge.map((s) => (s.event as { data: { attempt: number; error: string } }).data);
    expect(data.slice(0, 3).map((d) => d.attempt)).toEqual([1, 2, 3]);
    expect(data.every((d) => d.error.endsWith("(finish: length)"))).toBe(true);
    // Every typed request is a System 1 step: Jev was not asked (no key), so each has its fallback first.
    const fallback = steps.find((s) => (s.event as { type: string }).type === "system1.fallback");
    expect((fallback?.event as { data: { trigger: string } }).data.trigger).toBe("missing_key");
    expect(steps.some((s) => s.agent === "system1:column")).toBe(true);
  });

  it("finishes when the typed judge times out (the seen-on-production failure)", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const replies = auditReplies({ pack: "sales-orders", cube: SALES_CUBE });
    const models = recordedModels((turn) => {
      if (turn.system.includes(TYPED_JUDGE_TASK)) throw new Error("The operation was aborted due to timeout");
      return replies(turn);
    });
    await executeAudit(database, runId, models);
    const run = await getRun(database, runId);
    expect(run.status).toBe("done");
    expect(run.domain).toBe("sales-orders");
  });

  it("never pauses: an unsure or Generic first pick runs every stage to the AI's verdict (AC-27)", async () => {
    const uploadId = await upload("sales-orders.csv");
    for (const script of [
      { pack: "sales-orders", confidence: 0.2 },
      { pack: "generic", confidence: 0.95, verdict: "sales-orders" },
    ]) {
      await reserve(database, CAPS.audit);
      const runId = await createRun(database, uploadId, CAPS.audit);
      await executeAudit(database, runId, recordedModels(auditReplies({ cube: SALES_CUBE, ...script })));
      const run = await getRun(database, runId);
      expect(run.status).toBe("done");
      expect(run.domain).toBe("sales-orders");
      const report = run.report as AuditResult;
      expect(report.domainVerdict).toMatchObject({ pack: "sales-orders", source: "ai" });
      const steps = await listSteps(database, runId);
      const agents = new Set(steps.filter((s) => s.model).map((s) => s.agent));
      for (const agent of ["ai_analyst", "cube_architect", "skeptic", "reporter"])
        expect(agents).toContain(agent);
      const types = steps.map((s) => (s.event as { type: string }).type);
      expect(types.at(-1)).toBe("run.finished");
      expect(types.some((t) => t.includes("needs_choice") || t.includes("overridden"))).toBe(false);
      expect((await budgetState(database)).reserved).toBe(0);
    }
  });

  it("finishes on the first pick with a fixed note when the AI analyst fails; the spending cap still stops the run", async () => {
    const uploadId = await upload("sales-orders.csv");
    const replies = auditReplies({ pack: "sales-orders", cube: SALES_CUBE });
    const audit = async (error: Error) => {
      await reserve(database, CAPS.audit);
      const runId = await createRun(database, uploadId, CAPS.audit);
      const models = recordedModels((turn) => {
        if (turn.system.includes("Read the file as a senior data analyst")) throw error;
        return replies(turn);
      });
      return { runId, done: executeAudit(database, runId, models) };
    };

    const broken = await audit(new Error("The operation was aborted due to timeout"));
    await broken.done;
    const run = await getRun(database, broken.runId);
    expect(run.status).toBe("done");
    const report = run.report as AuditResult;
    expect(report.domainVerdict).toMatchObject({ pack: "sales-orders", corrected: false, source: "ai" });
    expect(report.domain).toMatchObject({ pack: "sales-orders" });
    expect(report.notes).toEqual([{ text: ANALYST_UNAVAILABLE, by: "code", mark: "not_checkable" }]);
    expect(report.roles).toEqual([]);
    expect(report.findings.some((f) => f.origin === "ai")).toBe(false);
    // Code's own checks, the interpreters and the report are all there.
    const negative = report.findings.find((f) => f.title.startsWith("Negative quantities"));
    expect(negative).toMatchObject({ status: "proven", mark: "verified" });
    expect(report.coverage?.flagged).toBeGreaterThan(0);
    expect(report.plan.specialists.length).toBeGreaterThan(0);
    expect(report.report.ok).toBe(true);

    const steps = await listSteps(database, broken.runId);
    const events = steps.map((s) => s.event as { type: string; data: Record<string, unknown> });
    const guard = steps.find((s) => (s.event as { type: string }).type === "guardrail.triggered");
    expect(guard?.agent).toBe("ai_analyst");
    expect((guard?.event as { data: unknown }).data).toEqual({
      guard: "analyst_unavailable",
      reason: expect.stringMatching(/timeout/),
    });
    const calls = steps.filter((s) => s.agent === "ai_analyst" && s.model);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((s) => (s.event as { data: { ok: boolean } }).data.ok === false)).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "run.finished", data: { ok: true } });
    expect((await budgetState(database)).reserved).toBe(0);

    const capped = await audit(new BudgetError());
    await expect(capped.done).rejects.toThrow(BudgetError);
    expect((await getRun(database, capped.runId)).status).toBe("failed");
    expect((await budgetState(database)).reserved).toBe(0);
  });

  it("marks the run failed, keeps its events and still settles when an agent breaks", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const models = recordedModels(() => {
      throw new Error("gateway down");
    });
    await expect(executeAudit(database, runId, models)).rejects.toThrow("gateway down");
    expect((await getRun(database, runId)).status).toBe("failed");
    expect((await budgetState(database)).reserved).toBe(0);
  });

  it("stores the AI's results, marks and events without a schema change, and never calls an orchestrator", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const analyst = {
      findings: [{ statement: "Some orders may be missing their delivery address.", call: null }],
      notes: [{ text: "Payment terms are not recorded in this file." }],
    };
    await executeAudit(
      database,
      runId,
      recordedModels(auditReplies({ pack: "sales-orders", cube: SALES_CUBE, analyst })),
    );

    const report = (await getRun(database, runId)).report as AuditResult;
    expect(report.domainVerdict).toMatchObject({ pack: "sales-orders", corrected: false, source: "ai" });
    expect(report.notes).toEqual([
      { text: "Payment terms are not recorded in this file.", by: "AI analyst", mark: "not_checkable" },
    ]);
    const rows = await listFindings(database, runId);
    const origin = (r: (typeof rows)[number]) => (r.evidence as { origin?: string }).origin;
    expect(rows.filter((r) => origin(r) === "ai")).toEqual([
      expect.objectContaining({
        tool: "none",
        severity: "none",
        status: "rejected",
        reason: "no catalogue check can test this",
        evidence: expect.objectContaining({ mark: "not_checkable", hits: 0 }),
      }),
    ]);
    const coded = rows.filter((r) => origin(r) === "code" && r.status === "proven");
    expect(coded.length).toBeGreaterThan(0);
    expect(coded.every((r) => (r.evidence as { mark?: string }).mark === "verified")).toBe(true);

    const steps = await listSteps(database, runId);
    const types = steps.map((s) => (s.event as { type: string }).type);
    for (const type of ["domain.verified", "roles.read", "ai.finding.stated", "ai.finding.checked"])
      expect(types).toContain(type);
    for (const type of ["note.recorded", "analysis.built"]) expect(types).toContain(type);
    const planned = steps.find((s) => (s.event as { type: string }).type === "audit.planned");
    expect(planned?.agent).toBe("tools");
    expect(steps.some((s) => s.agent === "orchestrator")).toBe(false);
  });
});

describe("attempt numbers", () => {
  it("counts retries per role and starts again after a valid reply", () => {
    const attempt = attemptCounter();
    expect([attempt("skeptic", false), attempt("skeptic", false), attempt("skeptic", true)]).toEqual([
      1, 2, 3,
    ]);
    expect(attempt("reporter", true)).toBe(1);
    expect(attempt("skeptic", true)).toBe(1);
  });
});
