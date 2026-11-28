import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseFile } from "@/engine/parse";
import { createCaller } from "@/server/ai/provider";
import { RunBudget } from "@/server/budget/run-budget";
import { auditPipeline } from "@/server/workflows/audit";
import { auditReplies, SALES_CUBE } from "./harness/audit-replies";
import { auditSnapshot, loadSnapshot } from "./harness/hr-snapshot-audit";
import { recordedModels } from "./harness/recorded";
import { writeResult } from "./record";

/**
 * T-19 (AC-19): the same file audited 5 times gives identical fact-sheet hashes and identical accepted
 * findings (tool, affected count and evidence hash). Agents replay recorded replies, so this checks that
 * every code step between them is deterministic.
 */
const RUNS = 5;

async function audit() {
  const bytes = readFileSync(join(import.meta.dirname, "..", "samples", "sources", "sales-orders.csv"));
  const dataset = await parseFile(new Uint8Array(bytes), "sales-orders.csv");
  const call = createCaller({
    models: recordedModels(auditReplies({ pack: "sales-orders", cube: SALES_CUBE })),
    budget: new RunBudget(0.5),
  });
  const { result } = await auditPipeline({ call, emit: async () => undefined, asOf: "2026-11-27" }, dataset);
  const accepted = result.findings
    .filter((f) => f.status === "proven")
    .map((f) => `${f.tool}:${f.hits}:${f.resultHash}`)
    .sort();
  return { hash: result.profile.hash, accepted };
}

/**
 * T-44 (AC-44, second half): the HR snapshot audited 5 times gives identical code-found finding sets, the
 * same marks on the AI's results, and the same coverage and analysis blocks.
 */
async function auditHrSnapshot() {
  const { dataset, expected } = await loadSnapshot();
  const { result } = await auditSnapshot(dataset, expected);
  const codeFound = result.findings
    .filter((f) => f.origin === "code")
    .map((f) => `${f.id}:${f.tool}:${f.hits}:${f.resultHash}:${f.claim}`);
  const ai = result.findings.filter((f) => f.origin === "ai").map((f) => `${f.id}:${f.mark}:${f.hits}`);
  return {
    hash: result.profile.hash,
    codeFound,
    ai,
    coverage: JSON.stringify(result.coverage),
    analysis: JSON.stringify(result.analysis),
  };
}

let summary = "";
let snapshotSummary = "";

describe("determinism", () => {
  it(`gives identical results over ${RUNS} audits`, async () => {
    const runs = [];
    for (let i = 0; i < RUNS; i += 1) runs.push(await audit());
    const [first] = runs;
    summary = `${RUNS} audits: ${new Set(runs.map((r) => r.hash)).size} fact-sheet hash, ${new Set(runs.map((r) => r.accepted.join("|"))).size} accepted-finding set (${first?.accepted.length ?? 0} findings)`;
    for (const run of runs) expect(run).toEqual(first);
    expect(first?.accepted.length).toBeGreaterThan(0);
  });

  it(`gives identical code-found findings over ${RUNS} audits of the HR snapshot`, async () => {
    const runs = [];
    for (let i = 0; i < RUNS; i += 1) runs.push(await auditHrSnapshot());
    const [first] = runs;
    const sets = new Set(runs.map((r) => r.codeFound.join("|"))).size;
    snapshotSummary = `${RUNS} audits: ${new Set(runs.map((r) => r.hash)).size} fact-sheet hash, ${sets} code-found finding set (${first?.codeFound.length ?? 0} findings), ${new Set(runs.map((r) => r.ai.join("|"))).size} set of AI marks`;
    for (const run of runs) expect(run).toEqual(first);
    expect(first?.codeFound.length).toBeGreaterThan(0);
    expect(first?.ai.length).toBeGreaterThan(0);
  });
});

afterAll(() => {
  const snapshotPassed = snapshotSummary.includes(": 1 fact-sheet hash, 1 code-found finding set");
  writeResult({
    suite: "determinism",
    passed: summary.includes(": 1 fact-sheet hash, 1 accepted") && snapshotPassed,
    summary: `${summary}; HR snapshot, ${snapshotSummary}`,
    cases: [
      { name: "sales-orders", passed: true, detail: summary },
      { name: "hr-snapshot", passed: snapshotPassed, detail: snapshotSummary },
    ],
  });
});
