import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseFile } from "@/engine/parse";
import { getPack, runPack } from "@/packs";
import type { PackRun } from "@/packs/run";
import { writeResult, type SuiteResult } from "./record";

/**
 * T-7 (AC-7): one labelled file per MVP pack. Every check in the pack's §5.9.4 row must run and fire on its
 * planted defect, and every metric must equal the answer computed independently in
 * fixtures/domains/build_fixtures.py (plain arithmetic, never the engine).
 */
const PACKS = ["ledger", "payables", "receivables", "sales-orders", "sales-pipeline", "hr", "projects"];
const DIR = join(import.meta.dirname, "fixtures", "domains");
const cases: SuiteResult["cases"] = [];

type Measures = Record<string, number>;
interface Expected {
  table: string;
  asOf: string;
  checks: Record<string, { rows?: number[]; fires?: boolean; measures?: Measures }>;
  metrics: Record<string, number | Measures | null>;
}

/** Equal to 1e-9 relative: the same arithmetic summed in a different order can differ in the last bits. */
const same = (a: unknown, b: number) =>
  typeof a === "number" && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

function checkProblems(run: PackRun, expected: Expected): string[] {
  const missing = run.notRun.map((n) => `${n.title} did not run (missing ${n.missing.join(", ")})`);
  const results = new Map(run.checks.map((c) => [c.title, c.output]));
  const per = Object.entries(expected.checks).flatMap(([title, want]) => {
    const out = results.get(title);
    if (!out) return [`${title}: no result`];
    const rows = new Set(out.hits.map((h) => h.row));
    return [
      ...(want.rows ?? []).filter((r) => !rows.has(r)).map((r) => `${title}: planted row ${r} not reported`),
      ...(want.fires && out.hits.length === 0 ? [`${title}: did not fire`] : []),
      ...Object.entries(want.measures ?? {}).flatMap(([k, v]) =>
        same(out.measures[k], v) ? [] : [`${title}: ${k} = ${String(out.measures[k])}, expected ${v}`],
      ),
    ];
  });
  const unlisted = run.checks
    .filter((c) => !(c.title in expected.checks))
    .map((c) => `${c.title}: has no planted defect`);
  return [...missing, ...per, ...unlisted];
}

function metricProblems(run: PackRun, expected: Expected): string[] {
  const values = new Map(run.metrics.map((m) => [m.id, m.value]));
  return Object.entries(expected.metrics).flatMap(([id, want]) => {
    const got = values.get(id);
    if (want === null || typeof want === "number")
      return want === got || (want !== null && same(got, want))
        ? []
        : [`${id} = ${String(got)}, expected ${String(want)}`];
    const record = (got ?? {}) as Measures;
    const keys = new Set([...Object.keys(want), ...Object.keys(record)]);
    return [...keys].flatMap((k) =>
      same(record[k], want[k] ?? Number.NaN)
        ? []
        : [`${id}.${k} = ${String(record[k])}, expected ${String(want[k])}`],
    );
  });
}

describe("domain packs on labelled files", () => {
  it.each(PACKS)("%s", async (id) => {
    const expected = JSON.parse(readFileSync(join(DIR, id, "expected.json"), "utf8")) as Expected;
    const bytes = readFileSync(join(DIR, id, `${expected.table}.csv`));
    const dataset = await parseFile(new Uint8Array(bytes), `${expected.table}.csv`);
    const run = runPack(getPack(id), dataset, expected.table, expected.asOf);
    const problems = [...checkProblems(run, expected), ...metricProblems(run, expected)];
    cases.push({
      name: id,
      passed: problems.length === 0,
      detail:
        problems.length === 0
          ? `${run.checks.length} checks fired, ${run.metrics.length} metrics exact`
          : problems.join("; "),
    });
    expect(problems).toEqual([]);
  });
});

afterAll(() => {
  writeResult({
    suite: "domains",
    passed: cases.length === PACKS.length && cases.every((c) => c.passed),
    summary: `${cases.filter((c) => c.passed).length}/${PACKS.length} packs: every check fires on its planted defect, every metric matches its independent answer`,
    cases,
  });
});
