import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { table } from "@/engine/cube/fixtures";
import { encodeDataset } from "@/engine/dataset/codec";
import type { Cell, Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import { auditCalls } from "@/engine/tools/candidates";
import { fill, random } from "@/engine/tools/fixtures";
import { WITHHELD } from "@/engine/verify/notes";
import { auditReplies, dataBlock, PAYABLES_CUBE, REPORT_REPLY } from "../../../evals/harness/audit-replies";
import {
  auditRecorded,
  loadSnapshot,
  SNAPSHOT_CUBE,
  snapshotAnalyst,
  snapshotScript,
} from "../../../evals/harness/hr-snapshot-audit";
import { CutOff, recordedModels, type Turn } from "../../../evals/harness/recorded";
import { budgetState, reserve } from "../budget/budget";
import { CAPS } from "../budget/run-budget";
import type { Db } from "../db/client";
import { listSteps } from "../db/queries/events";
import { listCubes, listFindings } from "../db/queries/results";
import { createRun, getRun } from "../db/queries/runs";
import { insertUpload } from "../db/queries/uploads";
import { resetTables, testDb } from "../db/test-db";
import { attemptCounter, executeAudit, type AuditResult } from "./audit";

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

  it("stores the AI's results, marks and events without a schema change, and never calls an orchestrator", async () => {
    const uploadId = await upload("invoices.csv");
    await reserve(database, CAPS.audit);
    const runId = await createRun(database, uploadId, CAPS.audit);
    const analyst = {
      findings: [{ statement: "Some invoices may be missing their purchase order.", call: null }],
      notes: [{ text: "Payment terms are not recorded in this file." }],
    };
    await executeAudit(
      database,
      runId,
      recordedModels(auditReplies({ pack: "payables", cube: PAYABLES_CUBE, analyst })),
    );

    const report = (await getRun(database, runId)).report as AuditResult;
    expect(report.domainVerdict).toMatchObject({ pack: "payables", corrected: false, source: "ai" });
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

/** A 120-column file: one id, then two numeric columns for every category column. */
function wideDataset(): Dataset {
  const next = random(7);
  const kinds = fill(119, (i) => (i % 3 === 2 ? "g" : "m"));
  const headers = ["row_id", ...kinds.map((kind, i) => `${kind}_${i + 2}`)];
  const colours = ["red", "green", "blue", "grey"];
  const rows = fill(200, (r): Cell[] => [
    r + 1,
    ...kinds.map((kind) =>
      kind === "g" ? (colours[Math.floor(next() * 4)] ?? "red") : Math.round(next() * 10_000) / 100,
    ),
  ]);
  return { sha256: "wide", format: "csv", tables: [table("wide", headers, rows)] };
}

const WIDE_CUBE = {
  ...PAYABLES_CUBE,
  table: "wide",
  grain: "row_id",
  factType: "entity" as const,
  dimensions: [{ name: "g_4", column: "g_4" }],
  measures: [{ name: "total", column: "m_2", agg: "sum" as const, additivity: "additive" as const }],
  groupingSets: [[], ["g_4"]],
};

describe("coverage (T-38, AC-38)", () => {
  it("ends every planned call of a 120-column file as passed, flagged or not run with a reason", async () => {
    const dataset = wideDataset();
    const { result } = await auditRecorded(dataset, auditReplies({ pack: "generic", cube: WIDE_CUBE }));
    const planned = auditCalls(dataset, { asOf: "2026-11-28" });
    const { coverage, plan } = result;
    if (!coverage) throw new Error("no coverage block");
    expect(dataset.tables[0]?.columns).toHaveLength(120);

    // Every call code planned is in the result (a pack check that repeats one runs once, under its own title).
    expect(plan.calls.length).toBeGreaterThanOrEqual(planned.calls.length);
    const count = (calls: { tool: string }[], tool: string) => calls.filter((c) => c.tool === tool).length;
    for (const tool of new Set(planned.calls.map((c) => c.tool)))
      expect(count(plan.calls, tool), tool).toBeGreaterThanOrEqual(count(planned.calls, tool));
    expect(plan.calls.every((c) => c.mandatory)).toBe(true);

    // Passed + flagged + not run = everything planned: the calls, plus what could not be planned at all
    // (columns over the pair limit, the three outcome checks with no outcome, pack items with no column).
    const unplanned = planned.notRun.length + 3 + result.notRun.length;
    expect(coverage.passed + coverage.flagged + coverage.notRun.length).toBe(plan.calls.length + unplanned);
    expect(coverage.flagged).toBe(plan.calls.filter((c) => c.hits > 0).length);
    expect(coverage.notRun.every((n) => n.title.length > 0 && n.reason.length > 0)).toBe(true);

    // Nothing is cut by column position: the last column gets its per-column checks.
    const titles = new Set(plan.calls.map((c) => c.title));
    for (const title of ["Validity of m_120", "Single value in m_120", "Outliers in m_120"])
      expect(titles.has(title), title).toBe(true);
    // Pair checks stop at 60 columns, and the other 60 are listed, not dropped.
    expect(coverage.notRun.filter((n) => /over the 60-column limit/.test(n.reason))).toHaveLength(60);
  });
});

describe("roles and AI text in the audit (T-39, AC-39; AC-41)", () => {
  it("ticks a role that fits; shows one that does not, unticked, and lists the checks that need it", async () => {
    const { dataset, expected } = await loadSnapshot();
    const roles = [
      { role: "outcome", column: "study_field", reason: "It may record what happened." },
      { role: "protected", column: "sex", reason: "A personal attribute." },
    ];
    const analyst = { ...snapshotAnalyst(expected), roles };
    const { result } = await auditRecorded(dataset, auditReplies(snapshotScript(expected, { analyst })));
    expect(result.roles).toEqual([
      { ...roles[0], verified: false, why: "an outcome needs exactly two distinct values" },
      { ...roles[1], verified: true },
    ]);
    const waiting = result.coverage?.notRun.filter((n) => n.reason === "needs a confirmed outcome column");
    expect(waiting?.map((n) => n.title)).toEqual([
      "Balance of the outcome",
      "Outcome rate by group",
      "Columns that give the outcome away",
    ]);
    expect(result.plan.calls.some((c) => c.tool === "class_balance")).toBe(false);
    expect(result.analysis?.outcome).toBeUndefined();

    const ticked = await auditRecorded(dataset, auditReplies(snapshotScript(expected)));
    expect(ticked.result.roles?.[0]).toMatchObject({ role: "outcome", column: "left_firm", verified: true });
    const tools = new Set(ticked.result.plan.calls.map((c) => c.tool));
    for (const tool of ["class_balance", "group_rates", "target_leakage"]) expect(tools.has(tool)).toBe(true);
    expect(ticked.result.analysis?.outcome?.column).toBe("left_firm");
  });

  it("asks once for a restatement, then withholds a text that still states a number", async () => {
    const { dataset, expected } = await loadSnapshot();
    const analyst = {
      reasons: ["There are 34 columns about staff."],
      findings: [{ statement: "About 37 people look too young.", call: null }],
      notes: [{ text: "Roughly 40 percent of people left." }],
    };
    const restated = {
      texts: [
        { id: "d0", text: "The columns describe staff." },
        { id: "a1", text: "About 37 people look too young." },
        { id: "n0", text: "Many people left." },
      ],
    };
    const script = snapshotScript(expected, { analyst, extra: { "Restate each sentence": restated } });
    const { result, turns } = await auditRecorded(dataset, auditReplies(script));
    expect(turns.filter((t) => t.system.includes("Restate each sentence"))).toHaveLength(1);
    expect(result.domainVerdict?.reasons).toEqual(["The columns describe staff."]);
    expect(result.notes).toEqual([{ text: "Many people left.", by: "AI analyst", mark: "not_checkable" }]);
    const ai = result.findings.filter((f) => f.origin === "ai");
    expect(ai).toEqual([expect.objectContaining({ id: "a1", mark: "withheld", claim: WITHHELD })]);
    expect(ai[0]?.severity).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/37 people|40 percent|columns about staff/);
  });
});

describe("AI prose around code's findings (AC-42, report grounding)", () => {
  it("withholds an interpretation or a report that keeps an untraced number; the findings still show", async () => {
    const { dataset, expected } = await loadSnapshot();
    const extra = {
      "Explain the verified findings": (turn: Turn) => ({
        interpretations: (dataBlock(turn.prompt, "findings") as { id: string }[]).map(({ id }) => ({
          id,
          meaning: "This touches about 12% of the file.",
          fix: null,
          relatedTo: [],
        })),
      }),
      "Restate each sentence": { texts: [] },
      "Write the audit report": { ...REPORT_REPLY, analysis: "There are 99 unusual rows." },
    };
    const { result, turns } = await auditRecorded(dataset, auditReplies(snapshotScript(expected, { extra })));
    const ticked = result.findings.filter((f) => f.mark === "verified");
    expect(ticked.length).toBeGreaterThan(10);
    for (const f of ticked) {
      expect(f, f.id).toMatchObject({ status: "proven", meaning: WITHHELD });
      expect(f.claim, f.id).not.toBe(WITHHELD);
    }
    // One restatement request for the specialists' texts; two report drafts, then the report is withheld.
    expect(turns.filter((t) => t.system.includes("Restate each sentence"))).toHaveLength(1);
    expect(turns.filter((t) => t.system.includes("Write the audit report"))).toHaveLength(2);
    expect(result.report).toMatchObject({ ok: false, headline: "Report withheld", untraced: ["99"] });
    expect(result.report.analysis).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/12% of the file|99 unusual/);
  });
});

const DELAYS: [task: string, agent: string, ms: number][] = [
  ["For every column listed", "typer", 60],
  ["Decide which business domain", "classifier", 60],
  ["Design a data cube", "architect", 150],
  ["Read the file as a senior data analyst", "analyst", 250],
  ["Explain the verified findings", "specialist", 120],
  ["Act as a sceptical senior auditor", "skeptic", 120],
  ["Write the audit report", "reporter", 100],
];

describe("staged parallel flow (T-48, AC-48)", () => {
  it("starts stage 3 together, the interpreters with the Skeptic, and never runs more than 4 model calls", async () => {
    const { dataset, expected } = await loadSnapshot();
    const replies = auditReplies(snapshotScript(expected, { pack: "hr" }));
    const spans: { agent: string; start: number; end: number }[] = [];
    const events: { type: string; at: number }[] = [];
    let active = 0;
    let most = 0;
    const delayed = async (turn: Turn) => {
      const [, agent = "?", ms = 0] = DELAYS.find(([task]) => turn.system.includes(task)) ?? [];
      const span = { agent, start: performance.now(), end: 0 };
      spans.push(span);
      active += 1;
      most = Math.max(most, active);
      await new Promise((resolve) => setTimeout(resolve, ms));
      active -= 1;
      span.end = performance.now();
      return replies(turn);
    };
    const began = performance.now();
    const { result } = await auditRecorded(dataset, delayed, {
      emit: async (type) => void events.push({ type, at: performance.now() }),
    });
    const elapsed = performance.now() - began;
    const at = (type: string) => events.find((e) => e.type === type)?.at ?? Number.NaN;
    const of = (agent: string) => spans.filter((s) => s.agent === agent);
    const together = (group: { start: number; end: number }[]) =>
      Math.max(...group.map((s) => s.start)) < Math.min(...group.map((s) => s.end));

    // Stage 3: every code check, the AI analyst and the cube design all start before any of them finishes.
    const checks = { start: at("run.step.started"), end: at("audit.planned") };
    const stage3 = [checks, ...of("analyst"), ...of("architect")];
    expect(stage3).toHaveLength(3);
    expect(together(stage3)).toBe(true);
    expect(at("cube.built")).toBeGreaterThan(checks.start);
    // Stage 5: the interpreters and the Skeptic start together.
    const stage5 = [...of("specialist"), ...of("skeptic")];
    expect(of("specialist").length).toBeGreaterThanOrEqual(2);
    expect(together(stage5)).toBe(true);
    // The gateway limit holds, and the work really overlapped: faster than its calls laid end to end.
    expect(most).toBeGreaterThanOrEqual(3);
    expect(most).toBeLessThanOrEqual(4);
    const endToEnd = spans.reduce((n, s) => n + (s.end - s.start), 0);
    expect(elapsed).toBeLessThan(endToEnd);
    expect(elapsed).toBeLessThan(60_000);
    expect(result.profile.tables[0]).toMatchObject({ rows: 1500, columns: 34 });
    expect(SNAPSHOT_CUBE.table).toBe(result.cube.definition?.table);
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
