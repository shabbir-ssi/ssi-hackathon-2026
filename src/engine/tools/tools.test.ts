import { describe, expect, it } from "vitest";
import { ValidationError } from "@/lib/errors";
import type { Cell, Dataset } from "../dataset/types";
import { table } from "../cube/fixtures";
import { runTool, TOOLS } from "./registry";
import { TOOL_NAMES } from "./types";

const dataset = (...tables: ReturnType<typeof table>[]): Dataset => ({ sha256: "x", format: "csv", tables });
const repeat = <T>(n: number, row: T) => Array.from({ length: n }, () => row);

describe("registry", () => {
  it("has exactly one implementation per catalogue name", () => {
    expect([...TOOLS.keys()].sort()).toEqual([...TOOL_NAMES].sort());
  });

  it("rejects unknown tools and bad arguments before running anything", () => {
    const d = dataset(table("t", ["a"], [[1]]));
    expect(() => runTool(d, "drop_table", {})).toThrow(ValidationError);
    expect(() => runTool(d, "validity", { table: "t" })).toThrow(/invalid arguments/);
    expect(() => runTool(d, "validity", { table: "t", column: "a", extra: 1 })).toThrow(/invalid arguments/);
  });
});

describe("impact ratio (29 CFR 1607.4(D))", () => {
  const rows: Cell[][] = [
    ...repeat(7, ["A", "hired"]),
    ...repeat(23, ["A", "rejected"]),
    ...repeat(16, ["B", "hired"]),
    ...repeat(29, ["B", "rejected"]),
    ...repeat(3, ["C", "hired"]),
  ];
  const d = dataset(table("applicants", ["group", "outcome"], rows));
  const result = runTool(d, "impact_ratio", {
    table: "applicants",
    group: "group",
    outcome: "outcome",
    positive: "hired",
  });

  it("matches the known answer 7/30 ÷ 16/45 = 0.65625 and flags it", () => {
    expect(result.measures.ratio_A).toBeCloseTo(0.65625, 12);
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0]?.detail).toMatch(/screening flag for HR review, not a finding of discrimination/);
  });

  it("hides the group under 5 people instead of comparing it", () => {
    expect(result.measures.hiddenGroups).toBe(1);
    expect(result.measures).not.toHaveProperty("ratio_C");
  });
});

describe("UK gender pay gap", () => {
  const men = [20, 22, 24, 26, 28].map((pay, i) => ["M", pay, i < 3 ? 1000 : 0]);
  const women = [16, 18, 20, 22, 24].map((pay, i) => ["F", pay, i < 2 ? 500 : 0]);
  const d = dataset(table("pay", ["gender", "hourly_pay", "bonus"], [...men, ...women]));
  const m = runTool(d, "pay_gap", {
    table: "pay",
    gender: "gender",
    hourlyPay: "hourly_pay",
    bonus: "bonus",
  }).measures;

  it("computes the six measures with gap = (men − women) ÷ men × 100", () => {
    expect(m.mean_hourly_gap_pct).toBeCloseTo(((24 - 20) / 24) * 100, 10);
    expect(m.median_hourly_gap_pct).toBeCloseTo(((24 - 20) / 24) * 100, 10);
    expect(m.mean_bonus_gap_pct).toBeCloseTo(50, 10);
    expect(m.men_receiving_bonus_pct).toBe(60);
    expect(m.women_receiving_bonus_pct).toBe(40);
    expect(m.quartile_lower_women_pct).toBeGreaterThan(m.quartile_upper_women_pct as number);
  });

  it("refuses when either group has under 5 people", () => {
    const small = dataset(
      table(
        "pay",
        ["gender", "hourly_pay"],
        [...men.slice(0, 4), ...women].map((r) => r.slice(0, 2)),
      ),
    );
    expect(
      runTool(small, "pay_gap", { table: "pay", gender: "gender", hourlyPay: "hourly_pay" }).applicable,
    ).toBe(false);
  });
});

describe("quality tools", () => {
  const t = table(
    "people",
    ["id", "joined", "salary"],
    [
      ["1", "2026-01-05", 100],
      ["2", "2026-02-01", null],
      ["3", "2026-03-09", 300],
      ["3", "2026-03-09", 300],
    ],
  );
  const d = dataset(t);

  it("completeness flags columns below the minimum", () => {
    const out = runTool(d, "completeness", { table: "people" });
    expect(out.hits.map((h) => h.column)).toEqual(["salary"]);
    expect(out.measures.salary).toBe(0.75);
  });

  it("uniqueness lists repeated rows", () => {
    expect(runTool(d, "uniqueness", { table: "people" }).hits.map((h) => h.row)).toEqual([3]);
  });

  it("currency measures the age of the latest record", () => {
    const out = runTool(d, "currency", { table: "people", column: "joined", asOf: "2026-11-27" });
    expect(out.measures).toMatchObject({ latest: "2026-03-09", ageDays: 263 });
    expect(out.hits).toHaveLength(1);
  });

  it("consistency counts every rule's breaks", () => {
    const out = runTool(d, "consistency", {
      table: "people",
      rules: [{ kind: "compare_value", column: "salary", op: "<=", value: 200 }],
    });
    expect(out.measures).toMatchObject({ hits: 2, rule_1_compare_value: 2 });
  });
});

describe("cross-field rules", () => {
  it("balances debits and credits per journal entry", () => {
    const d = dataset(
      table(
        "gl",
        ["entry", "debit", "credit"],
        [
          ["J1", 100, 0],
          ["J1", 0, 100],
          ["J2", 50, 0],
          ["J2", 0, 40],
        ],
      ),
    );
    const out = runTool(d, "cross_field_rule", {
      table: "gl",
      rule: { kind: "group_balance", group: "entry", debit: "debit", credit: "credit" },
    });
    expect(out.hits.map((h) => h.detail)).toEqual(["entry J2 is out of balance by 10"]);
  });

  it("caps hours per person per day and finds weekend entries", () => {
    const d = dataset(
      table(
        "time",
        ["person", "day", "hours"],
        [
          ["Ana", "2026-11-23", 14],
          ["Ana", "2026-11-23", 11],
          ["Ben", "2026-11-28", 4],
        ],
      ),
    );
    const cap = runTool(d, "cross_field_rule", {
      table: "time",
      rule: { kind: "group_sum_max", group: ["person", "day"], column: "hours", max: 24 },
    });
    const weekend = runTool(d, "cross_field_rule", {
      table: "time",
      rule: { kind: "weekday", column: "day", allowed: [1, 2, 3, 4, 5] },
    });
    expect(cap.hits).toHaveLength(1);
    expect(weekend.hits.map((h) => h.row)).toEqual([2]);
  });
});

describe("statistics tools", () => {
  const values = [10, 11, 9, 10, 12, 11, 10, 9, 11, 10, 95];
  const d = dataset(
    table(
      "m",
      ["month", "spend"],
      values.map((v, i) => [`2026-${String(i + 1).padStart(2, "0")}-01`, v]),
    ),
  );

  it("scores a price against its own product's prices with group", () => {
    // Desks cost 420 and chairs 18; one chair keyed ten times too high (180) is only unusual for a chair.
    const rows: Cell[][] = [
      ...repeat(12, ["desk", 420]),
      ...repeat(11, ["chair", 18]),
      ["chair", 180],
      ["lamp", 999],
    ];
    const prices = dataset(table("o", ["product", "unit_price"], rows));
    const grouped = runTool(prices, "modified_z", { table: "o", column: "unit_price", group: "product" });
    expect(grouped.hits.map((h) => h.row)).toEqual([23]);
    // Desks all cost the same (nothing to score); the lamp group has one value.
    expect(grouped.measures).toMatchObject({
      groups: 3,
      groups_scored: 1,
      groups_with_one_value: 1,
      groups_under_10: 1,
    });
    expect(grouped.hits[0]?.detail).toBe("180 against a median of 18 for its product (|M| > 3.5)");
  });

  it("scores a mostly-zero column by its MeanAD form", () => {
    const discounts: Cell[][] = [...repeat(20, [0]), ...repeat(6, [0.05]), [0.1], [0.75]];
    const d2 = dataset(table("o", ["discount"], discounts));
    const result = runTool(d2, "modified_z", { table: "o", column: "discount" });
    expect(result.hits.map((h) => h.value)).toEqual([0.75]);
  });

  it("flags the outlier row with both outlier rules", () => {
    expect(runTool(d, "modified_z", { table: "m", column: "spend" }).hits.map((h) => h.row)).toEqual([10]);
    expect(runTool(d, "tukey_fences", { table: "m", column: "spend" }).hits.map((h) => h.row)).toEqual([10]);
  });

  it("only estimates a Theil-Sen slope after a significant trend", () => {
    expect(runTool(d, "theil_sen", { table: "m", column: "spend", order: "month" }).applicable).toBe(false);
  });

  it("says why Benford does not apply to a small sample", () => {
    expect(runTool(d, "benford", { table: "m", column: "spend" })).toMatchObject({
      applicable: false,
      reason: expect.stringMatching(/300/),
    });
  });
});
