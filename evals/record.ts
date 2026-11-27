import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Writes an eval suite's results to evals/results/<suite>.json, read by the app's "Why trust this" page. */
export interface SuiteResult {
  suite: string;
  passed: boolean;
  summary: string;
  cases: { name: string; passed: boolean; detail: string }[];
}

export function writeResult(result: SuiteResult): void {
  const dir = join(import.meta.dirname, "results");
  mkdirSync(dir, { recursive: true });
  const body = { ...result, ranAt: new Date().toISOString() };
  writeFileSync(join(dir, `${result.suite}.json`), `${JSON.stringify(body, null, 2)}\n`);
}
