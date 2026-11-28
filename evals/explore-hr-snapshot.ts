/**
 * Prints every flagged and not-run code check on the HR snapshot fixture: a quick look when changing the
 * generator or a tool.
 *
 *   bun evals/explore-hr-snapshot.ts
 */
import { auditCalls, outcomeCalls } from "@/engine/tools/candidates";
import { parseFile } from "@/engine/parse";
import { runTool } from "@/engine/tools/registry";
import { HR_SNAPSHOT, hrSnapshot } from "./generators/hr-snapshot";

const { bytes, expected } = hrSnapshot();
const dataset = await parseFile(bytes, `${HR_SNAPSHOT.table}.csv`);
const roles = {
  table: HR_SNAPSHOT.table,
  outcome: expected.outcome.column,
  positive: expected.outcome.positive,
  protected: expected.protected,
};
const lines: string[] = [];
const started = performance.now();
for (const plan of [auditCalls(dataset), outcomeCalls(dataset, roles)]) {
  for (const call of plan.calls) {
    const out = runTool(dataset, call.tool, call.args);
    const hits = Number(out.measures.hits ?? 0);
    if (!out.applicable) lines.push(`not run  ${call.tool}  ${call.title}: ${out.reason}`);
    else if (hits > 0) lines.push(`FLAGGED  ${call.tool}  ${call.title}: ${hits} · ${out.hits[0]?.detail}`);
  }
  lines.push(`${plan.calls.length} calls, ${plan.notRun.length} unplanned`);
}
lines.push(`${(performance.now() - started).toFixed(0)} ms`);
process.stdout.write(`${lines.join("\n")}\n`);
