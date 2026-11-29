import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { CubeDefinition } from "@/engine/cube/definition";
import { executePlan, type MetricPlan } from "@/engine/cube/plan";
import type { Cell, Dataset } from "@/engine/dataset/types";
import { linkQuestion } from "@/engine/linker/linker";
import { parseFile } from "@/engine/parse";
import { compareResults } from "@/engine/verify/compare";
import { runSql } from "@/server/sql/sandbox";
import { ordersDataset } from "./harness/ask-fixture";
import { writeResult, type SuiteResult } from "./record";

/**
 * T-11 (AC-11), T-13 and T-22 (code parts): ~60 golden questions. Each replays a recorded metric plan
 * (key 1, run on the cube engine) and a recorded SQL query (key 2, run in the sandbox); both must agree
 * with each other and with the answer computed independently in fixtures/qa/build_qa.py.
 */
interface GoldenSet {
  dataset: string;
  file: string;
  table: string;
  cube: CubeDefinition;
  cases: { question: string; plan: MetricPlan; sql: string; expected: Record<string, Cell>[] }[];
}

const DIR = join(import.meta.dirname, "fixtures");
const sets = JSON.parse(readFileSync(join(DIR, "qa", "golden.json"), "utf8")) as GoldenSet[];
const cases: SuiteResult["cases"] = [];

async function load(set: GoldenSet): Promise<Dataset> {
  return parseFile(new Uint8Array(readFileSync(join(DIR, "domains", set.dataset, set.file))), set.file);
}

describe.each(sets.map((s) => [s.dataset, s] as const))("golden questions on %s", (_, set) => {
  it.each(set.cases.map((c) => [c.question, c] as const))("%s", async (question, golden) => {
    const dataset = await load(set);
    const table = dataset.tables.find((t) => t.id === set.table);
    if (!table) throw new Error(`no table ${set.table}`);
    const plan = executePlan(golden.plan, { table, cubes: [{ def: set.cube }], packMetrics: [] });
    const sql = await runSql(dataset, golden.sql);
    const planRows = plan.ok ? plan.result.rows : [];
    const checks = [
      compareResults(planRows, sql.rows),
      compareResults(planRows, golden.expected),
      compareResults(sql.rows, golden.expected),
    ];
    const passed = plan.ok && checks.every((c) => c.agree);
    cases.push({
      name: question,
      passed,
      detail: passed ? "two keys agree with the independent answer" : checks.map((c) => c.detail).join("; "),
    });
    expect(plan.ok).toBe(true);
    expect(checks.map((c) => c.detail)).toEqual(checks.map(() => expect.stringMatching(/row\(s\) match$/)));
  });
});

describe("refusals by code", () => {
  it.each(["What did Ana Ortiz spend?", "how much revenue came from ben cho"])(
    "refuses %j as a question about one person",
    async (question) => {
      const dataset = await ordersDataset();
      const [table] = dataset.tables;
      if (!table) throw new Error("no table");
      const people = linkQuestion(question, table).people;
      cases.push({ name: question, passed: people > 0, detail: "refused: names one person" });
      expect(people).toBeGreaterThan(0);
    },
  );
});

afterAll(() => {
  writeResult({
    suite: "qa",
    passed: cases.every((c) => c.passed),
    summary: `${cases.filter((c) => c.passed).length}/${cases.length} golden questions: both keys agree with an independent answer; person questions refused`,
    cases,
  });
});
