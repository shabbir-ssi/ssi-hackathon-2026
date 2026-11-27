import "server-only";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

/** Eval results written by `bun run evals:ci` (which runs before every build), read for the trust pages. */
export interface EvalCase {
  name: string;
  passed: boolean;
  detail: string;
}

export interface EvalSuite {
  suite: string;
  passed: boolean;
  summary: string;
  ranAt: string;
  cases: EvalCase[];
}

const DIR = join(process.cwd(), "evals", "results");
const ORDER = ["math", "detectors", "domains", "qa", "determinism", "ai"];

export async function loadEvalSuites(): Promise<EvalSuite[]> {
  "use cache";
  const files = await readdir(DIR).catch(() => [] as string[]);
  const suites = await Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (f) => JSON.parse(await readFile(join(DIR, f), "utf8")) as EvalSuite),
  );
  return suites.sort((a, b) => ORDER.indexOf(a.suite) - ORDER.indexOf(b.suite));
}
