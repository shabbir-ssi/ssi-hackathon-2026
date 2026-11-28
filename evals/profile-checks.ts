/**
 * Prints how long each tool takes on the AC-45 timing file (100,000 rows × 60 columns), slowest first.
 *
 *   bun evals/profile-checks.ts
 */
import { auditCalls } from "@/engine/tools/candidates";
import { runTool } from "@/engine/tools/registry";
import { wideOrders } from "./generators/wide";

const dataset = wideOrders(100_000);
const spent = new Map<string, { ms: number; calls: number }>();
for (const call of auditCalls(dataset, { asOf: "2026-11-28" }).calls) {
  const started = performance.now();
  runTool(dataset, call.tool, call.args);
  const entry = spent.get(call.tool) ?? { ms: 0, calls: 0 };
  spent.set(call.tool, { ms: entry.ms + performance.now() - started, calls: entry.calls + 1 });
}
const lines = [...spent]
  .sort((a, b) => b[1].ms - a[1].ms)
  .map(
    ([tool, { ms, calls }]) =>
      `${tool.padEnd(26)} ${String(calls).padStart(5)} calls ${ms.toFixed(0).padStart(7)} ms`,
  );
process.stdout.write(`${lines.join("\n")}\n`);
