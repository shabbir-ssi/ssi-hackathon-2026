import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseFile } from "@/engine/parse";
import { auditCalls, outcomeCalls, type CheckPlan } from "@/engine/tools/candidates";
import { runTool } from "@/engine/tools/registry";
import type { ToolName, ToolOutput } from "@/engine/tools/types";
import { getPack, runPack } from "@/packs";
import type { PackRun } from "@/packs/run";
import { HR_SNAPSHOT, hrSnapshot, type HrSnapshotExpected } from "./generators/hr-snapshot";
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

/**
 * Amendment A1 (§10.9, AC-44, code side): the fictional HR snapshot with its planted defects. Each result
 * code finds on its own must fire with the count the generator planted, and nothing else may fire.
 */
const SNAPSHOT_DIR = join(DIR, "hr-snapshot");
const SNAPSHOT_CASES = 12;

describe("HR snapshot fixture: the code-found results of §10.9", async () => {
  const file = `${HR_SNAPSHOT.table}.csv`;
  const bytes = new Uint8Array(readFileSync(join(SNAPSHOT_DIR, file)));
  const expected = JSON.parse(
    readFileSync(join(SNAPSHOT_DIR, "expected.json"), "utf8"),
  ) as HrSnapshotExpected;
  const want = expected.results;
  const dataset = await parseFile(bytes, file);
  const run = (plan: CheckPlan) =>
    plan.calls.map((call) => ({ call, out: runTool(dataset, call.tool, call.args) }));
  const results = [
    ...run(auditCalls(dataset)),
    ...run(
      outcomeCalls(dataset, {
        table: expected.table,
        outcome: expected.outcome.column,
        positive: expected.outcome.positive,
        protected: expected.protected,
      }),
    ),
  ];
  const of = (tool: ToolName) => results.filter((r) => r.call.tool === tool).map((r) => r.out);
  const flagged = (tool: ToolName) => of(tool).filter((out) => out.hits.length > 0);
  const where = (tool: ToolName) => flagged(tool).flatMap((out) => out.hits.map((h) => h.where));
  const only = (tool: ToolName): ToolOutput => {
    const [out, ...rest] = flagged(tool);
    if (!out || rest.length > 0) throw new Error(`expected exactly one flagged ${tool} call`);
    return out;
  };
  /** Runs the assertions and records the case, so the results file shows each §10.9 result by name. */
  const result = (name: string, detail: string, assertions: () => void) =>
    it(name, () => {
      let passed = false;
      try {
        assertions();
        passed = true;
      } finally {
        cases.push({ name: `hr-snapshot: ${name}`, passed, detail });
      }
    });

  result(
    "the committed file is the generated one",
    `${expected.rows} rows × ${expected.columns.length} columns, no date column`,
    () => {
      const generated = hrSnapshot();
      expect(Buffer.from(bytes).equals(Buffer.from(generated.bytes))).toBe(true);
      expect(expected).toEqual(JSON.parse(JSON.stringify(generated.expected)));
      expect(dataset.tables[0]?.rows).toBe(expected.rows);
      expect(dataset.tables[0]?.columns.map((c) => c.id)).toEqual(expected.columns);
    },
  );

  result("1 · a job-history count coded two ways", `${want.conditional_constant.rows.length} rows`, () => {
    const out = only("conditional_constant");
    expect(out.hits.map((h) => h.row)).toEqual(want.conditional_constant.rows);
    expect(out.measures).toMatchObject({
      by: want.conditional_constant.by,
      hits: want.conditional_constant.rows.length,
    });
    expect(out.hits[0]?.detail).toMatch(/career_years − years_at_firm is always 1 when prior_employers = 0/);
  });

  result("2 · three pay-rate columns that are noise", want.noise_column.join(", "), () => {
    expect(where("noise_column")).toEqual(want.noise_column);
  });

  result("3 · three single-value columns", want.constant_column.join(", "), () => {
    expect(where("constant_column")).toEqual(want.constant_column);
  });

  result("4 · a rating fully decided by the salary rise", `cut at ${want.threshold_dependency.cut}`, () => {
    expect(where("threshold_dependency")).toEqual([want.threshold_dependency.where]);
    expect(only("threshold_dependency").measures.cut_1).toBe(want.threshold_dependency.cut);
  });

  result(
    "5 · ages too low for the education level (implies rule, called directly)",
    `${want.implies.rows.length} rows`,
    () => {
      const out = runTool(dataset, "cross_field_rule", { table: expected.table, rule: want.implies.rule });
      expect(out.hits.map((h) => h.row)).toEqual(want.implies.rows);
      expect(out.hits.every((h) => h.column === "age_years")).toBe(true);
    },
  );

  result("6 · no time dimension", "no date column", () => {
    expect(only("time_axis").measures).toMatchObject(want.time_axis);
  });

  result(
    "7 · an imbalanced outcome and one collinear pair",
    `${want.class_balance.count} of ${expected.rows} left`,
    () => {
      expect(only("class_balance").measures).toMatchObject({
        rarer: want.class_balance.rarer,
        n: expected.rows,
      });
      expect(only("class_balance").measures.share).toBeCloseTo(want.class_balance.share, 12);
      expect(want.class_balance.share).toBeLessThan(0.2);
      expect(where("collinear_pair")).toEqual(want.collinear_pair);
    },
  );

  result(
    "8 · a protected attribute with a significant outcome difference",
    want.group_rates.flagged.join(", "),
    () => {
      const hits = only("group_rates").hits;
      expect(hits.map((h) => h.column).sort()).toEqual([...want.group_rates.flagged].sort());
      const labelled = hits.filter((h) => /protected attribute/.test(h.detail)).map((h) => h.column);
      expect(labelled).toEqual(want.group_rates.protectedFlagged);
    },
  );

  result("9 · gaps in the integer id", `${want.id_gaps.missing} numbers missing`, () => {
    expect(where("id_gaps")).toEqual([want.id_gaps.where]);
    expect(only("id_gaps").measures.missing).toBe(want.id_gaps.missing);
  });

  result(
    "the old result is gone: no outliers in the salary-rise column",
    "not run: fewer than 20 distinct values",
    () => {
      for (const column of want.outliers_not_run) {
        const out = runTool(dataset, "outliers", { table: expected.table, column });
        expect(out, column).toMatchObject({
          applicable: false,
          hits: [],
          reason: "fewer than 20 distinct values",
        });
      }
      expect(flagged("outliers")).toEqual([]);
    },
  );

  result("nothing else fires", "no other structure, relationship or leakage result", () => {
    for (const tool of QUIET) expect(flagged(tool), tool).toEqual([]);
  });
});

const QUIET: ToolName[] = [
  "hidden_nulls",
  "duplicate_ignoring_id",
  "functional_dependency",
  "arithmetic_identity",
  "target_leakage",
  "key_uniqueness",
  "validity",
  "uniqueness",
  "category_variants",
];

afterAll(() => {
  writeResult({
    suite: "domains",
    passed: cases.length === PACKS.length + SNAPSHOT_CASES && cases.every((c) => c.passed),
    summary: `${cases.filter((c) => c.passed).length}/${PACKS.length + SNAPSHOT_CASES} cases: ${PACKS.length} packs where every check fires on its planted defect and every metric matches its independent answer; the HR snapshot's planted results found with the planted counts`,
    cases,
  });
});
