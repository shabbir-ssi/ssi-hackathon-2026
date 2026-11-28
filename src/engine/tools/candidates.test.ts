import { describe, expect, it } from "vitest";
import { table } from "../cube/fixtures";
import type { Cell, Dataset } from "../dataset/types";
import {
  auditCalls,
  coverageOf,
  outcomeCalls,
  packCalls,
  PAIR_COLUMN_LIMIT,
  TREND_ROW_LIMIT,
} from "./candidates";
import { dataset, fill, random } from "./fixtures";
import { runTool } from "./registry";
import { TOOL_NAMES, type ToolName, type ToolOutput } from "./types";

/** T-38 (AC-38): every deterministic tool is planned for every eligible column, key and pair. */
const ROWS = 320;
const next = random(31);

/** 120 columns: an id, 69 measures (10 of them with gaps), 49 categories and one left/stayed outcome. */
function wide(): Dataset {
  const measures = fill(69, (m) => `m${String(m).padStart(2, "0")}`);
  const categories = fill(49, (c) => `c${String(c).padStart(2, "0")}`);
  const rows = fill(ROWS, (r): Cell[] => [
    r + 1,
    ...measures.map((_, m) => (m >= 59 && r % 10 === 0 ? null : Math.round(next() * 10_000) / 10)),
    ...categories.map((_, c) => `v${Math.floor(next() * (2 + (c % 5)))}`),
    r % 6 === 0 ? "left" : "stayed",
  ]);
  return dataset(table("wide", ["staff_id", ...measures, ...categories, "status"], rows));
}

const d = wide();
const plan = auditCalls(d);
const count = (tool: ToolName) => plan.calls.filter((c) => c.tool === tool).length;
const run = (calls: typeof plan.calls) =>
  new Map<string, ToolOutput>(calls.map((c) => [c.id, runTool(d, c.tool, c.args)]));

describe("auditCalls on a 120-column file", () => {
  it("plans one call per column for the every-column tools", () => {
    expect(count("validity")).toBe(120);
    expect(count("constant_column")).toBe(120);
    expect(count("hidden_nulls")).toBe(120);
    expect(count("category_variants")).toBe(50);
    expect(count("outliers")).toBe(69);
    expect(count("noise_column")).toBe(69);
    expect(count("benford")).toBe(69);
  });

  it("plans the key and table tools once", () => {
    for (const tool of [
      "completeness",
      "uniqueness",
      "format_limit_truncation",
      "id_mangled_to_date",
      "totals_tie_out",
      "aggregation_mismatch",
      "time_axis",
      "key_uniqueness",
      "id_gaps",
      "duplicate_ignoring_id",
      "injection_scan",
      "error_values",
      "spearman_bh",
      "arithmetic_identity",
    ] as const)
      expect(count(tool), tool).toBe(1);
  });

  it("forms pairs from the 60 fullest columns and lists the other 60 as not run", () => {
    // By empty share then name: 110 columns are full, so the 49 categories then m00–m10 fill the 60.
    const over = plan.notRun.filter((n) => n.title.startsWith("Pair checks on "));
    expect(over).toHaveLength(120 - PAIR_COLUMN_LIMIT);
    expect(over[0]?.reason).toMatch(/over the 60-column limit/);
    expect(over.map((n) => n.title)).toContain("Pair checks on m11");
    expect(over.map((n) => n.title)).toContain("Pair checks on m68");
    expect(count("collinear_pair")).toBe((11 * 10) / 2);
    expect(count("conditional_constant")).toBe((11 * 10) / 2);
    expect(count("functional_dependency")).toBe((49 * 48) / 2);
    expect(count("threshold_dependency")).toBe(11 * 49);
  });

  it("leaves out formula tools, the Ask-flow outlier tools and tools that need a pack rule", () => {
    const planned = new Set(plan.calls.map((c) => c.tool));
    const absent = TOOL_NAMES.filter((t) => !planned.has(t)).sort();
    expect(absent).toEqual(
      [
        "class_balance",
        "consistency",
        "cross_field_rule",
        "currency",
        "cycle_detection",
        "fisher_exact",
        "foreign_key",
        "group_rates",
        "hardcoded_constant",
        "impact_ratio",
        "inconsistent_formula",
        "mann_kendall",
        "modified_z",
        "ols",
        "pay_gap",
        "pettitt",
        "range_omits_adjacent",
        "target_leakage",
        "theil_sen",
        "tukey_fences",
      ].sort(),
    );
  });

  it("gives every call a unique id and valid arguments, and accounts for each one", () => {
    expect(new Set(plan.calls.map((c) => c.id)).size).toBe(plan.calls.length);
    const outputs = run(plan.calls);
    const coverage = coverageOf(plan.calls, outputs, plan.notRun);
    expect(coverage.passed + coverage.flagged + coverage.notRun.length).toBe(
      plan.calls.length + plan.notRun.length,
    );
    expect(coverage.flagged).toBeGreaterThan(0);
    expect(coverage.notRun.every((n) => n.title.length > 0 && n.reason.length > 0)).toBe(true);
  });

  it("is the same plan every time", () => {
    expect(auditCalls(wide())).toEqual(plan);
  });
});

describe("auditCalls on other shapes", () => {
  const dated = dataset(
    table(
      "sales",
      ["order_no", "day", "amount", "ethnicity"],
      fill(40, (i): Cell[] => [`A${i}`, `2026-01-${String(1 + (i % 28)).padStart(2, "0")}`, i * 3, "x"]),
    ),
  );

  it("adds the trend tools and currency when there is a date column", () => {
    const calls = auditCalls(dated, { asOf: "2026-06-30" }).calls;
    const tools = calls.map((c) => c.tool);
    for (const tool of ["mann_kendall", "theil_sen", "pettitt", "currency"] as const)
      expect(tools.filter((t) => t === tool)).toHaveLength(1);
    expect(calls.find((c) => c.tool === "mann_kendall")?.args).toEqual({
      table: "sales",
      column: "amount",
      order: "day",
    });
    expect(auditCalls(dated).calls.some((c) => c.tool === "currency")).toBe(false);
  });

  it("lists the trend tools as not run past the row limit instead of dropping them", () => {
    const long = dataset(
      table(
        "log",
        ["day", "amount"],
        fill(TREND_ROW_LIMIT + 1, (i): Cell[] => ["2026-01-01", i]),
      ),
    );
    const { calls, notRun } = auditCalls(long);
    expect(calls.some((c) => c.tool === "mann_kendall")).toBe(false);
    expect(notRun.filter((n) => /limited to 2000 rows/.test(n.reason))).toHaveLength(3);
  });

  it("says why a special-category column and a table without a key are not checked", () => {
    const [t] = dated.tables;
    const marked = dataset({
      ...(t ?? table("sales", [], [])),
      columns: (t?.columns ?? []).map((c) => (c.id === "ethnicity" ? { ...c, specialCategory: true } : c)),
    });
    const { calls, notRun } = auditCalls(marked);
    expect(calls.some((c) => JSON.stringify(c.args).includes("ethnicity"))).toBe(false);
    expect(notRun).toContainEqual({
      title: "Checks on ethnicity",
      reason: "special-category column: never checked per column",
    });
    const keyless = dataset(table("k", ["a", "b"], [[1, 2]]));
    expect(auditCalls(keyless).notRun).toContainEqual({
      title: "One record under two ids in k",
      reason: "no key column",
    });
  });

  it("adds the formula tools only for a dataset with formulas", () => {
    const formulas = [{ table: "sales", cell: "C2", text: "=A2+1", cached: 1 }];
    const tools = auditCalls({ ...dated, formulas }).calls.map((c) => c.tool);
    expect(tools).toContain("inconsistent_formula");
    expect(auditCalls(dated).calls.map((c) => c.tool)).not.toContain("inconsistent_formula");
  });

  it("gives pack checks stable ids of their own", () => {
    const checks = [{ title: "Duplicate rows", tool: "uniqueness" as const, args: { table: "sales" } }];
    expect(packCalls(checks)).toEqual([{ id: "p1", ...checks[0] }]);
  });
});

describe("outcomeCalls", () => {
  it("lists the three outcome checks as not run until an outcome is confirmed", () => {
    const { calls, notRun } = outcomeCalls(d, { table: "wide" });
    expect(calls).toEqual([]);
    expect(notRun.map((n) => n.reason)).toEqual(fill(3, () => "needs a confirmed outcome column"));
  });

  it("plans balance, rates over every category and leakage for every other column", () => {
    const roles = { table: "wide", outcome: "status", positive: "left", protected: ["c03", "m01"] };
    const { calls, notRun } = outcomeCalls(d, roles);
    expect(calls.filter((c) => c.tool === "class_balance")).toHaveLength(1);
    expect(calls.filter((c) => c.tool === "target_leakage")).toHaveLength(PAIR_COLUMN_LIMIT);
    const rates = calls.find((c) => c.tool === "group_rates")?.args as Record<string, unknown>;
    expect(rates.columns).toHaveLength(49);
    expect(rates).toMatchObject({ outcome: "status", positive: "left", protected: ["c03"] });
    expect(notRun).toHaveLength(60);
    const coverage = coverageOf(calls, run(calls), notRun);
    expect(coverage.passed + coverage.flagged + coverage.notRun.length).toBe(calls.length + notRun.length);
  });
});

describe("coverageOf", () => {
  const calls = auditCalls(dataset(table("k", ["a", "b"], [[1, 2]]))).calls.slice(0, 3);
  const [first, second, third] = calls;

  it("counts passed and flagged and keeps the reason for everything not run", () => {
    const outputs = new Map<string, ToolOutput>([
      [first?.id ?? "", { applicable: true, hits: [], measures: { hits: 0 } }],
      [second?.id ?? "", { applicable: true, hits: [], measures: { hits: 4 } }],
      [third?.id ?? "", { applicable: false, reason: "too few rows", hits: [], measures: {} }],
    ]);
    expect(coverageOf(calls, outputs, [{ title: "Extra", reason: "no key column" }])).toEqual({
      passed: 1,
      flagged: 1,
      notRun: [
        { title: "Extra", reason: "no key column" },
        { title: third?.title, reason: "too few rows" },
      ],
    });
  });

  it("reports a call with no output as not run", () => {
    expect(coverageOf(calls, new Map()).notRun.map((n) => n.reason)).toEqual(
      fill(3, () => "the check did not run"),
    );
  });
});
