import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { auditReplies, PAYABLES_CUBE } from "../../../evals/harness/audit-replies";
import { CutOff, recordedModels } from "../../../evals/harness/recorded";
import { budgetState, reserve } from "../budget/budget";
import { CAPS } from "../budget/run-budget";
import type { Db } from "../db/client";
import { listSteps } from "../db/queries/events";
import { listCubes, listFindings } from "../db/queries/results";
import { createRun, getRun } from "../db/queries/runs";
import { insertUpload } from "../db/queries/uploads";
import { resetTables, testDb } from "../db/test-db";
import { PACK_IDS } from "@/packs";
import { attemptCounter, executeAudit, type AuditResult } from "./audit";
import type { DomainQuestion } from "./domain";

let database: Db;
beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => resetTables(database));

async function upload(file: string): Promise<string> {
  const bytes = readFileSync(join(process.cwd(), "evals", "fixtures", "domains", "payables", file));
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
  it("proves the planted duplicate payment, grounds the report, records every call and settles the budget", async () => {
    const uploadId = await upload("invoices.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const models = recordedModels(auditReplies({ pack: "payables", cube: PAYABLES_CUBE }));
    await executeAudit(database, runId, models);

    const run = await getRun(database, runId);
    const report = run.report as AuditResult;
    expect(run.status).toBe("done");
    expect(report.domain).toMatchObject({ pack: "payables", askUser: false });
    expect(report.cube.status).toBe("built");
    const duplicate = report.findings.find((f) => f.title.startsWith("Duplicate payments"));
    expect(duplicate).toMatchObject({ status: "proven", severity: "high", hits: 1 });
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
    const uploadId = await upload("invoices.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const replies = auditReplies({ pack: "payables", cube: PAYABLES_CUBE });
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
    const uploadId = await upload("invoices.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const replies = auditReplies({ pack: "payables", cube: PAYABLES_CUBE });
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
    const uploadId = await upload("invoices.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const models = recordedModels(auditReplies({ pack: "payables", confidence: 0.4, cube: PAYABLES_CUBE }));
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
      suggested: "payables",
      suggestedLabel: "Accounts payable",
      confidence: 0.4,
      reasons: ["column names match"],
      missing: [],
    });
    expect(question.spentUsd).toBeCloseTo(spent, 6);
    expect(question.options.map((o) => o.id).sort()).toEqual([...PACK_IDS].sort());
    expect(question.options[0]).toMatchObject({ id: "payables", runnable: true });
    expect(question.options.at(-1)).toMatchObject({ id: "generic", runnable: true });
    expect(run.report).toEqual({ needsDomain: true, ...question });
  });

  it("marks the run failed, keeps its events and still settles when an agent breaks", async () => {
    const uploadId = await upload("invoices.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const models = recordedModels(() => {
      throw new Error("gateway down");
    });
    await expect(executeAudit(database, runId, models)).rejects.toThrow("gateway down");
    expect((await getRun(database, runId)).status).toBe("failed");
    expect((await budgetState(database)).reserved).toBe(0);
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
