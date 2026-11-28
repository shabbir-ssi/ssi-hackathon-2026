import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { BudgetError } from "@/lib/errors";
import { PACK_IDS } from "@/packs";
import { auditReplies, SALES_CUBE } from "../../../evals/harness/audit-replies";
import { CutOff, recordedModels } from "../../../evals/harness/recorded";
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
import type { DomainQuestion } from "./domain";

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
    expect(report.domain).toMatchObject({ pack: "sales-orders", askUser: false });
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
    expect(await listCubes(database, uploadId)).toHaveLength(1);
    const budget = await budgetState(database);
    expect(budget.reserved).toBe(0);
    expect(budget.spent).toBeCloseTo(Number(run.costUsd), 6);
  });

  it("finishes without column meanings when the semantic typer's replies are always cut off", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const replies = auditReplies({ pack: "sales-orders", cube: SALES_CUBE });
    const models = recordedModels((turn) =>
      turn.system.includes("For every column listed") ? new CutOff('{"columns":[{"table"') : replies(turn),
    );
    await executeAudit(database, runId, models);

    expect((await getRun(database, runId)).status).toBe("done");
    const types = (await listSteps(database, runId)).map((s) => (s.event as { type: string }).type);
    expect(types).toContain("semantics.skipped");
    expect(types.at(-1)).toBe("run.finished");
    const typer = (await listSteps(database, runId)).filter((s) => s.agent === "semantic_typer" && s.model);
    const data = typer.map((s) => (s.event as { data: { attempt: number; error: string } }).data);
    expect(data.map((d) => d.attempt)).toEqual([1, 2, 3]);
    expect(data.every((d) => d.error.endsWith("(finish: length)"))).toBe(true);
    expect(typer.every((s) => s.output === null && s.tokensOut > 0)).toBe(true);
  });

  it("finishes without column meanings when the semantic typer times out (seen on production)", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const replies = auditReplies({ pack: "sales-orders", cube: SALES_CUBE });
    const models = recordedModels((turn) => {
      if (turn.system.includes("For every column listed"))
        throw new Error("The operation was aborted due to timeout");
      return replies(turn);
    });
    await executeAudit(database, runId, models);

    expect((await getRun(database, runId)).status).toBe("done");
    const steps = await listSteps(database, runId);
    const skipped = steps.find((s) => (s.event as { type: string }).type === "semantics.skipped");
    expect((skipped?.event as { data?: { reason?: string } }).data?.reason).toMatch(/timeout/);
  });

  it("stops after the classifier when it is unsure, settles to what was spent and asks with every pack (§9 #38)", async () => {
    const uploadId = await upload("sales-orders.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const models = recordedModels(auditReplies({ pack: "sales-orders", confidence: 0.4, cube: SALES_CUBE }));
    await executeAudit(database, runId, models);

    const run = await getRun(database, runId);
    expect(run.status).toBe("needs_domain");
    expect(Number(run.reservedUsd)).toBe(0);
    const steps = await listSteps(database, runId);
    const calls = steps.filter((s) => s.model);
    // Only the semantic typer and the domain classifier ran: no cube architect, orchestrator or later agent.
    expect(calls.map((s) => s.agent)).toEqual(["semantic_typer", "domain_classifier"]);
    const spent = calls.reduce((n, s) => n + Number(s.costUsd), 0);
    expect(Number(run.costUsd)).toBeCloseTo(spent, 6);
    const budget = await budgetState(database);
    expect(budget.reserved).toBe(0);
    expect(budget.spent).toBeCloseTo(spent, 6);
    expect(await listFindings(database, runId)).toHaveLength(0);
    expect(await listCubes(database, uploadId)).toHaveLength(0);

    const events = steps.map((s) => s.event as { type: string; data: Record<string, unknown> });
    expect(events.slice(-2).map((e) => e.type)).toEqual(["domain.needs_choice", "run.finished"]);
    expect(events.at(-1)?.data).toEqual({ ok: true, needsDomain: true });
    const question = events.at(-2)?.data as unknown as DomainQuestion;
    expect(question).toMatchObject({
      suggested: "sales-orders",
      suggestedLabel: "Sales orders",
      confidence: 0.4,
      reasons: ["column names match"],
      missing: [],
    });
    expect(question.spentUsd).toBeCloseTo(spent, 6);
    expect(question.options.map((o) => o.id).sort()).toEqual([...PACK_IDS].sort());
    expect(question.options[0]).toMatchObject({ id: "sales-orders", runnable: true });
    expect(question.options.at(-1)).toMatchObject({ id: "generic", runnable: true });
    expect(run.report).toEqual({ needsDomain: true, ...question });
  });

  it("asks on a Generic first pick too, never for missing columns, and runs a domain the user picks as theirs (§9 #40)", async () => {
    const uploadId = await upload("sales-orders.csv");
    const audit = async (
      script: { pack: string; confidence?: number; verdict?: string },
      picked?: "sales-orders",
    ) => {
      await reserve(database, CAPS.audit);
      const runId = await createRun(database, uploadId, CAPS.audit);
      const models = recordedModels(auditReplies({ cube: SALES_CUBE, ...script }));
      await executeAudit(database, runId, models, picked);
      return { run: await getRun(database, runId), steps: await listSteps(database, runId) };
    };

    const generic = await audit({ pack: "generic", confidence: 0.95 });
    expect(generic.run.status).toBe("needs_domain");
    expect(generic.run.report).toMatchObject({ needsDomain: true, suggested: "generic", missing: [] });
    expect(generic.steps.filter((s) => s.model).map((s) => s.agent)).toEqual([
      "semantic_typer",
      "domain_classifier",
    ]);

    // HR's required columns are not in this file. That is no reason to ask: the AI's domain stands, the
    // analyst verifies it, and the pack's checks are listed as not run (AC-47).
    const hr = await audit({ pack: "hr", confidence: 0.9 });
    expect(hr.run.status).toBe("done");
    const report = hr.run.report as AuditResult;
    expect(report.domainVerdict).toMatchObject({ pack: "hr", corrected: false, source: "ai" });
    expect(report.domain).toMatchObject({ pack: "hr", missing: ["Employee ID", "Hire date"] });
    expect(report.coverage?.notRun).toContainEqual({
      title: "Duplicate employee IDs",
      reason: "needs a column for: employee",
    });
    expect(hr.steps.some((s) => (s.event as { type: string }).type === "domain.needs_choice")).toBe(false);

    // The chooser's pick arrives as the new run's domain: it is the user's, whatever the analyst says.
    const picked = await audit({ pack: "generic", verdict: "hr" }, "sales-orders");
    expect(picked.run.status).toBe("done");
    const chosen = picked.run.report as AuditResult;
    expect(chosen.domainVerdict).toEqual({
      pack: "sales-orders",
      reasons: ["chosen by you"],
      firstPick: "sales-orders",
      corrected: false,
      source: "user",
    });
    expect(chosen.domain).toMatchObject({
      pack: "sales-orders",
      overridden: true,
      confidence: 1,
      askUser: false,
    });
    expect(picked.steps.some((s) => s.agent === "domain_classifier")).toBe(false);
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
    expect(report.domain).toMatchObject({ pack: "sales-orders", askUser: false });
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
