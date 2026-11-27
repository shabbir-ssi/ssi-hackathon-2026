import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseFile } from "@/engine/parse";
import { createCaller } from "@/server/ai/provider";
import { RunBudget } from "@/server/budget/run-budget";
import { auditPipeline } from "@/server/workflows/audit";
import { auditReplies, PAYABLES_CUBE } from "./harness/audit-replies";
import { recordedModels } from "./harness/recorded";
import { writeResult } from "./record";

/**
 * T-19 (AC-19): the same file audited 5 times gives identical fact-sheet hashes and identical accepted
 * findings (tool, affected count and evidence hash). Agents replay recorded replies, so this checks that
 * every code step between them is deterministic.
 */
const RUNS = 5;

async function audit() {
  const bytes = readFileSync(join(import.meta.dirname, "fixtures", "domains", "payables", "invoices.csv"));
  const dataset = await parseFile(new Uint8Array(bytes), "invoices.csv");
  const call = createCaller({
    models: recordedModels(auditReplies({ pack: "payables", cube: PAYABLES_CUBE })),
    budget: new RunBudget(0.5),
  });
  const { result } = await auditPipeline({ call, emit: async () => undefined, asOf: "2026-11-27" }, dataset);
  const accepted = result.findings
    .filter((f) => f.status === "proven")
    .map((f) => `${f.tool}:${f.hits}:${f.resultHash}`)
    .sort();
  return { hash: result.profile.hash, accepted };
}

let summary = "";

describe("determinism", () => {
  it(`gives identical results over ${RUNS} audits`, async () => {
    const runs = [];
    for (let i = 0; i < RUNS; i += 1) runs.push(await audit());
    const [first] = runs;
    summary = `${RUNS} audits: ${new Set(runs.map((r) => r.hash)).size} fact-sheet hash, ${new Set(runs.map((r) => r.accepted.join("|"))).size} accepted-finding set (${first?.accepted.length ?? 0} findings)`;
    for (const run of runs) expect(run).toEqual(first);
    expect(first?.accepted.length).toBeGreaterThan(0);
  });
});

afterAll(() => {
  writeResult({
    suite: "determinism",
    passed: summary.includes(": 1 fact-sheet hash, 1 accepted"),
    summary,
    cases: [{ name: "payables", passed: true, detail: summary }],
  });
});
