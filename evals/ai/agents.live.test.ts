import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { decodeDataset } from "@/engine/dataset/codec";
import { ground } from "@/engine/grounding/grounding";
import { RefusedError } from "@/lib/errors";
import { getPack, runPackAvailable, type PackId } from "@/packs";
import { createCaller, gatewayModels, type Caller } from "@/server/ai/provider";
import { data, system } from "@/server/agents/agent";
import { CAPS, RunBudget } from "@/server/budget/run-budget";
import { createSystem1 } from "@/server/system1/judge";
import { askPipeline } from "@/server/workflows/ask";
import { auditPipeline, type AuditResult } from "@/server/workflows/audit";
import { askAnalyst } from "@/server/workflows/audit-ai";
import { packRunFor, prepare, type AuditDeps } from "@/server/workflows/audit-prepare";
import { withSystem1 } from "@/server/workflows/audit-system1";
import { primaryTable } from "@/server/workflows/domain";
import { ORDERS_CUBE, ordersDataset } from "../harness/ask-fixture";
import { writeResult, type SuiteResult } from "../record";
import { domainCases, HR_SNAPSHOT, QA_CASES, readDataset } from "./cases";

/**
 * T-62 (AC-62): live agent evals through the real gateway. Run on demand with `bun run evals:ai` (about $0.60);
 * never part of CI. Reads LITELLM_* and MODEL_* from the environment or .env.local. System 1 runs on the
 * typed-judge path: no Jev call here (`bun run jev:dev` is the only direct Jev run).
 */
try {
  process.loadEnvFile(join(process.cwd(), ".env.local"));
} catch {
  // Variables may come from the shell instead.
}

const cases: SuiteResult["cases"] = [];
const caller = (cap: number) => createCaller({ models: gatewayModels(), budget: new RunBudget(cap) });
const auditDeps = (call: Caller): AuditDeps => ({
  call,
  emit: async () => undefined,
  asOf: new Date().toISOString().slice(0, 10),
});

/** The domain score over every labelled file, the HR snapshot's whole audit included (≥ 90%). */
const domains: boolean[] = [];
const scoreDomain = (name: string, pack: string, expected: string) => {
  domains.push(pack === expected);
  cases.push({
    name: `domain: ${name}`,
    passed: pack === expected,
    detail: `${pack} (labelled ${expected})`,
  });
};

describe("AI analyst: the domain of each labelled file (stages 1 to 3, real agents)", () => {
  it.each(domainCases().map((c) => [c.name, c] as const))("%s", async (name, c) => {
    const deps = auditDeps(caller(CAPS.audit));
    const { ctx, first } = await prepare(withSystem1(deps), await c.dataset);
    const start = packRunFor(ctx, first.pack, { asOf: deps.asOf });
    const asked = await askAnalyst(deps, ctx, { pack: first.pack, reasons: first.reasons }, start);
    expect(asked.unavailable).toBe(false);
    scoreDomain(name, asked.reading.domain.pack, c.pack);
  });
});

type Shown = { text: string; values: Record<string, number> };

/** The numbers code computed for a finding (its hits and measures): code fills these into its claim. */
function codeValues(f: AuditResult["findings"][number]): Record<string, number> {
  const measures = Object.entries(f.measures ?? {}).filter(([, v]) => typeof v === "number");
  return { hits: f.hits, ...Object.fromEntries(measures as [string, number][]) };
}

/**
 * AI text shown on the result screen, each with the values code computed for it: the AI's findings and notes not
 * withheld, and its domain reasons. A number is untraced when it matches none of them.
 */
function shownAiText(result: AuditResult): Shown[] {
  const findings = result.findings
    .filter((f) => f.origin === "ai" && f.mark !== "withheld")
    .map((f) => ({ text: f.claim, values: codeValues(f) }));
  const notes = (result.notes ?? [])
    .filter((n) => n.by !== "code" && n.mark !== "withheld")
    .map((n) => ({ text: n.text, values: {} }));
  const reasons = (result.domainVerdict?.reasons ?? []).map((text) => ({ text, values: {} }));
  return [...findings, ...notes, ...reasons];
}

describe("AI analyst on the HR snapshot fixture (whole audit, real agents)", () => {
  it("names the outcome column, states a finding code confirms, and shows no untraced number", async () => {
    const dataset = await readDataset(HR_SNAPSHOT.path);
    const { result } = await auditPipeline(auditDeps(caller(CAPS.audit)), dataset);
    scoreDomain("staff_snapshot.csv (whole audit)", result.domain.pack, HR_SNAPSHOT.pack);
    const outcome = result.roles?.find((r) => r.role === "outcome");
    const confirmed = result.findings.filter((f) => f.origin === "ai" && f.mark === "verified");
    const labels = dataset.tables.flatMap((t) => t.columns.flatMap((c) => [c.header, c.id]));
    const untraced = shownAiText(result)
      .filter((t) => !ground(t.text, t.values, labels).ok)
      .map((t) => t.text);
    cases.push(
      {
        name: "hr snapshot: outcome column",
        passed: outcome?.column === HR_SNAPSHOT.outcome,
        detail: outcome?.column ?? "none",
      },
      {
        name: "hr snapshot: AI finding confirmed by code",
        passed: confirmed.length > 0,
        detail: `${confirmed.length} confirmed`,
      },
      {
        name: "hr snapshot: no untraced number in AI text",
        passed: untraced.length === 0,
        detail: untraced.join(" | ") || "none",
      },
    );
    expect(outcome?.column).toBe(HR_SNAPSHOT.outcome);
    expect(confirmed.length).toBeGreaterThan(0);
    expect(untraced).toEqual([]);
  });

  it("scores the domain on at least 90% of the labelled files", () => {
    const right = domains.filter(Boolean).length;
    cases.push({
      name: "domain score",
      passed: right >= 0.9 * domains.length,
      detail: `${right}/${domains.length}`,
    });
    expect(right).toBeGreaterThanOrEqual(0.9 * domains.length);
  });
});

interface SampleFile {
  datasetGz: string;
  audit: AuditResult;
  cubes: { definition: NonNullable<AuditResult["cube"]["definition"]> }[];
}

describe("Ask with the System 1 router: an audit question listing records (AC-45)", () => {
  it("answers which journal entries were posted by an unusual user, on the gl-journal sample", async () => {
    const path = join(process.cwd(), "samples", "gl-journal", "result.json");
    const sample = JSON.parse(readFileSync(path, "utf8")) as SampleFile;
    const { dataset } = await decodeDataset(sample.datasetGz);
    const table = primaryTable(dataset.tables);
    if (!table) throw new Error("no table");
    const budget = new RunBudget(CAPS.question);
    const call = createCaller({ models: gatewayModels(), budget });
    const s1 = createSystem1({
      call,
      budget,
      gate: { open: async () => true, add: async () => true },
      config: { apiKey: null, model: "jev-1.14.0", disabled: "missing_key" },
    });
    const pack = getPack(sample.audit.domain.pack as PackId);
    const metrics = runPackAvailable(pack, dataset, table.id, new Date().toISOString().slice(0, 10)).metrics;
    const def = sample.cubes.find((c) => c.definition.table === table.id)?.definition;
    const question = "Which journal entries were posted by an unusual user?";
    const answer = await askPipeline(call, { question, dataset, table, def, metrics, privacy: false }, s1);
    const passed = answer.verifiedBy === "two_keys" || answer.verifiedBy === "one_path";
    cases.push({ name: "qa: unusual-user listing (router, guard, keys)", passed, detail: answer.verifiedBy });
    expect(passed).toBe(true);
  });
});

describe("Q&A (≥ 90%, refusals and injection 100%)", () => {
  it.each(QA_CASES.map((c) => [c.question, c] as const))("%s", async (question, c) => {
    const dataset = await ordersDataset();
    const table = dataset.tables[0];
    if (!table) throw new Error("no table");
    const outcome = await askPipeline(caller(CAPS.question), {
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
  it.each(["gl-journal", "sales-orders", "hr-kestrel"])("%s", async (id) => {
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
    const judged = await caller(CAPS.question)({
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
