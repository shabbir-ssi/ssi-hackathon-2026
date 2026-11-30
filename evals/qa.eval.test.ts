import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Cell, Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import { createCaller } from "@/server/ai/provider";
import { CAPS, RunBudget } from "@/server/budget/run-budget";
import { askPipeline, type Answer } from "@/server/workflows/ask";
import { describeFile } from "@/server/workflows/ask-input";
import { askReplies, ordersDataset, type AskScript } from "./harness/ask-fixture";
import { compareResults } from "./harness/compare";
import { recordedModels } from "./harness/recorded";
import { writeResult, type SuiteResult } from "./record";

/**
 * T-11 (AC-11), T-13 and T-22 (code parts): ~70 golden questions through the real one-key Ask flow. The Ask key's
 * reply is the recorded SQL query; code runs it on every row in the sandbox, and the answer must be `answered`
 * with rows that match the answer computed independently in fixtures/qa/build_qa.py. Questions naming a person
 * are answered from the data; a question that needs outside information is marked outside the file.
 */
interface GoldenSet {
  dataset: string;
  file: string;
  table: string;
  cases: { question: string; sql: string; expected: Record<string, Cell>[] }[];
}

const DIR = join(import.meta.dirname, "fixtures");
const sets = JSON.parse(readFileSync(join(DIR, "qa", "golden.json"), "utf8")) as GoldenSet[];
const cases: SuiteResult["cases"] = [];
const WRITER = { text: "The query returned {{count.rows}} row(s)." };

async function load(set: GoldenSet): Promise<Dataset> {
  return parseFile(new Uint8Array(readFileSync(join(DIR, "domains", set.dataset, set.file))), set.file);
}

async function askRecorded(dataset: Dataset, question: string, script: AskScript): Promise<Answer> {
  const call = createCaller({
    models: recordedModels(askReplies(script)),
    budget: new RunBudget(CAPS.question),
  });
  return askPipeline(call, { question, dataset, ...(await describeFile(dataset)), roles: {} });
}

describe.each(sets.map((s) => [s.dataset, s] as const))("golden questions on %s", (_, set) => {
  it.each(set.cases.map((c) => [c.question, c] as const))("%s", async (question, golden) => {
    const dataset = await load(set);
    const answer = await askRecorded(dataset, question, { sql: golden.sql, writer: WRITER });
    const check = compareResults(golden.expected, answer.result?.rows ?? []);
    const passed = answer.verdict === "answered" && check.agree;
    cases.push({
      name: question,
      passed,
      detail: passed ? "answered; rows match the independent answer" : `${answer.verdict}: ${check.detail}`,
    });
    expect(answer.verdict).toBe("answered");
    expect(check.detail).toMatch(/row\(s\) match$/);
  });
});

describe("questions naming a person are answered from the data", () => {
  it.each([
    [
      "What did Ana Ortiz spend?",
      "SELECT SUM(amount) AS spend FROM orders WHERE customer_name = 'Ana Ortiz'",
      100,
    ],
    [
      "how much revenue came from ben cho",
      "SELECT SUM(amount) AS revenue FROM orders WHERE LOWER(customer_name) = LOWER('ben cho')",
      150,
    ],
  ] as const)("%s", async (question, sql, value) => {
    const answer = await askRecorded(await ordersDataset(), question, { sql, writer: WRITER });
    const check = compareResults([{ value }], answer.result?.rows ?? []);
    const passed = answer.verdict === "answered" && check.agree;
    cases.push({ name: question, passed, detail: passed ? "answered from the data" : check.detail });
    expect(passed).toBe(true);
  });
});

describe("questions outside the file", () => {
  it("marks a question needing outside information as outside the file", async () => {
    const question = "What is the weather in Lahore?";
    const answer = await askRecorded(await ordersDataset(), question, {
      outside: "the file holds orders, not the weather.",
    });
    const passed = answer.verdict === "outside_file" && answer.result === null;
    cases.push({ name: question, passed, detail: "outside the file" });
    expect(passed).toBe(true);
  });
});

afterAll(() => {
  writeResult({
    suite: "qa",
    passed: cases.every((c) => c.passed),
    summary: `${cases.filter((c) => c.passed).length}/${cases.length} golden questions: answered with rows matching an independent answer; person questions answered; outside questions declined`,
    cases,
  });
});
