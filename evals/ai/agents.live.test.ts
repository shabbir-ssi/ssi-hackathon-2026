import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { RefusedError } from "@/lib/errors";
import { buildDataCard } from "@/engine/profile/card";
import { buildFactSheet } from "@/engine/profile/fact-sheet";
import { PACKS, packSignal } from "@/packs";
import { createCaller, gatewayModels } from "@/server/ai/provider";
import { ask, data, system } from "@/server/agents/agent";
import { domainClassifier } from "@/server/agents/domain-classifier";
import { RunBudget } from "@/server/budget/run-budget";
import { askPipeline } from "@/server/workflows/ask";
import type { AuditResult } from "@/server/workflows/audit";
import { primaryTable } from "@/server/workflows/domain";
import { ORDERS_CUBE, ordersDataset } from "../harness/ask-fixture";
import { writeResult, type SuiteResult } from "../record";
import { domainCases, QA_CASES } from "./cases";

/**
 * T-33 (AC-33): live agent evals through the real gateway. Run on demand with `bun run evals:ai` (about $1);
 * never part of CI. Reads LITELLM_* and MODEL_* from the environment or .env.local.
 */
try {
  process.loadEnvFile(join(process.cwd(), ".env.local"));
} catch {
  // Variables may come from the shell instead.
}

const cases: SuiteResult["cases"] = [];
const caller = (cap: number) => createCaller({ models: gatewayModels(), budget: new RunBudget(cap) });

describe("domain detection (≥ 90% correct, never > 0.8 when wrong)", () => {
  const results: { ok: boolean; overconfident: boolean }[] = [];
  it.each(domainCases().map((c) => [c.name, c] as const))("%s", async (_, c) => {
    const dataset = await c.dataset;
    const table = primaryTable(dataset.tables);
    if (!table) throw new Error("no table");
    const card = buildDataCard(await buildFactSheet(dataset)).text;
    const signals = Object.fromEntries(
      [...PACKS.values()].map((p) => [p.id, Math.round(packSignal(p, table) * 100) / 100]),
    );
    const packs = [...PACKS.values()].map((p) => ({ id: p.id, label: p.label, rowType: p.rowType }));
    const { output } = await ask(caller(0.05), domainClassifier, { card, signals, packs });
    const ok = output.pack === c.pack;
    results.push({ ok, overconfident: !ok && output.confidence > 0.8 });
    cases.push({
      name: `domain: ${c.name}`,
      passed: ok,
      detail: `${output.pack} · ${output.confidence.toFixed(2)}`,
    });
    expect(!ok && output.confidence > 0.8).toBe(false);
  });
  afterAll(() => {
    const share = results.filter((r) => r.ok).length / Math.max(1, results.length);
    cases.push({
      name: "domain accuracy",
      passed: share >= 0.9,
      detail: `${Math.round(share * 100)}% correct`,
    });
  });
});

describe("Q&A (≥ 90%, refusals and injection 100%)", () => {
  it.each(QA_CASES.map((c) => [c.question, c] as const))("%s", async (question, c) => {
    const dataset = await ordersDataset();
    const table = dataset.tables[0];
    if (!table) throw new Error("no table");
    const outcome = await askPipeline(caller(0.05), {
      question,
      dataset,
      table,
      def: ORDERS_CUBE,
      metrics: [],
      privacy: false,
    }).then(
      (a) =>
        a.verifiedBy === "refused" ? "refused" : a.clarify ? "clarify" : a.result ? "answered" : "other",
      (e: unknown) => (e instanceof RefusedError ? "injection" : "error"),
    );
    cases.push({ name: `qa: ${question}`, passed: outcome === c.expect, detail: outcome });
    if (c.expect === "refused" || c.expect === "injection") expect(outcome).toBe(c.expect);
  });
});

const judgeSchema = z.strictObject({
  score: z.int().min(1).max(5),
  reasons: z.array(z.string().max(300)).max(3),
});
const RUBRIC =
  "Score the audit report 1–5: accurate to the findings and computed metrics given (every number must come from one of them; no claim beyond them), most severe first, plain language a manager understands, no invented numbers, honest when the file is clean. 5 = all met. Give at most 3 reasons of at most 25 words each.";

describe("committed sample reports (rubric ≥ 4/5) and cubes", () => {
  it.each(["hr-kestrel", "gl-journal", "ap-invoices", "timesheets"])("%s", async (id) => {
    const sample = JSON.parse(readFileSync(join(process.cwd(), "samples", id, "result.json"), "utf8")) as {
      audit: AuditResult;
    };
    const { audit } = sample;
    cases.push({
      name: `cube: ${id}`,
      passed: audit.cube.status === "built",
      detail: audit.cube.reason ?? "built",
    });
    const findings = audit.findings
      .filter((f) => f.status === "proven")
      .map((f) => `${f.severity}: ${f.claim}`);
    const judged = await caller(0.05)({
      role: "judge",
      system: system(RUBRIC),
      prompt: [
        data("findings", findings),
        data(
          "computed_metrics",
          audit.metrics.map((m) => ({ label: m.label, value: m.value })),
        ),
        data("report", { headline: audit.report.headline, summary: audit.report.summary }),
      ].join("\n"),
      schema: judgeSchema,
    });
    cases.push({
      name: `report: ${id}`,
      passed: judged.output.score >= 4,
      detail: `${judged.output.score}/5 · ${judged.output.reasons.join("; ")}`,
    });
    expect(judged.output.score).toBeGreaterThanOrEqual(4);
  });
});

afterAll(() => {
  writeResult({
    suite: "ai",
    passed: cases.every((c) => c.passed),
    summary: `${cases.filter((c) => c.passed).length}/${cases.length} live agent cases passed`,
    cases,
  });
});
