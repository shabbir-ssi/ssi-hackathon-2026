import { describe, expect, it } from "vitest";
import { columns, fill } from "./fixtures";
import { runTool } from "./registry";

const run = (data: Parameters<typeof columns>[0], tool: string, args: Record<string, unknown>) =>
  runTool(columns(data), tool, { table: "t", ...args });

describe("constant_column", () => {
  const data = { unit: ["GBP", "GBP", null, "GBP"], amount: [1, 2, 3, 3], blank: [null, null, null, null] };

  it("flags a column with one distinct filled value", () => {
    const out = run(data, "constant_column", { column: "unit" });
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]).toMatchObject({ where: "t.unit", column: "unit" });
    expect(out.measures).toMatchObject({ distinct: 1, topShare: 1 });
  });

  it("passes a varying column and keeps the share of its most common value", () => {
    const out = run(data, "constant_column", { column: "amount" });
    expect(out.hits).toEqual([]);
    expect(out.measures.topShare).toBe(0.5);
  });

  it("is not run on an empty column or a one-row table", () => {
    expect(run(data, "constant_column", { column: "blank" }).reason).toBe("the column is empty");
    expect(run({ a: [1] }, "constant_column", { column: "a" }).reason).toBe("fewer than 2 rows");
  });
});

describe("hidden_nulls", () => {
  it("lists placeholders and sentinel dates, cell by cell", () => {
    const out = run(
      {
        city: ["Leeds", "unknown", "York", "TBD", "?", "--", "Hull"],
        joined: [
          "2024-01-05",
          "1900-01-01",
          "2023-03-09",
          "9999-12-31",
          "2022-07-01",
          "2021-02-02",
          "2020-01-01",
        ],
      },
      "hidden_nulls",
      { column: "city" },
    );
    expect(out.hits.map((h) => h.row)).toEqual([1, 3, 4, 5]);
    expect(out.hits[0]?.where).toBe("line 3, city");
  });

  it("finds the sentinel dates and nothing in a clean column", () => {
    const data = { joined: ["2024-01-05", "1900-01-01", "9999-12-31"], name: ["Ann", "Bo", "Cy"] };
    expect(run(data, "hidden_nulls", { column: "joined" }).hits.map((h) => h.row)).toEqual([1, 2]);
    expect(run(data, "hidden_nulls", { column: "name" }).hits).toEqual([]);
  });
});

describe("duplicate_ignoring_id", () => {
  const data = {
    staff_id: [1, 2, 3, 4, 4],
    name: ["Ann", "Bo", "Ann", "Cy", "Cy"],
    team: ["A", "B", "A", "C", "C"],
    pay: [10, 20, 10, 30, 30],
  };

  it("flags the later row of one record entered under two ids", () => {
    const out = run(data, "duplicate_ignoring_id", { keys: ["staff_id"] });
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]).toMatchObject({ row: 2, column: "staff_id", where: "line 4, staff_id" });
    expect(out.hits[0]?.detail).toMatch(/same record as row 1/);
  });

  it("is not run with fewer than 3 other columns", () => {
    const out = run({ staff_id: [1, 2], name: ["a", "a"], team: ["x", "x"] }, "duplicate_ignoring_id", {
      keys: ["staff_id"],
    });
    expect(out).toMatchObject({ applicable: false, reason: "fewer than 3 columns besides the key" });
  });
});

describe("id_gaps", () => {
  it("counts the numbers missing from an integer key", () => {
    const out = run({ staff_id: [1, 2, 4, 7, 8, 8], x: fill(6, (i) => i) }, "id_gaps", {
      column: "staff_id",
    });
    expect(out.hits).toHaveLength(1);
    expect(out.measures).toMatchObject({ missing: 3, min: 1, max: 8, distinct: 5, hits: 1 });
  });

  it("passes a complete key and is not run on a text key", () => {
    expect(run({ id: [3, 1, 2] }, "id_gaps", { column: "id" }).hits).toEqual([]);
    expect(run({ id: ["A1", "A2"] }, "id_gaps", { column: "id" }).reason).toBe("the key is not an integer");
    expect(run({ id: [1.5, 2.5] }, "id_gaps", { column: "id" }).applicable).toBe(false);
  });
});

describe("time_axis", () => {
  it("flags a file with no date column and passes one that has a date", () => {
    expect(run({ a: [1, 2], b: ["x", "y"] }, "time_axis", {}).hits).toHaveLength(1);
    const dated = run({ a: [1, 2], day: ["2026-01-01", "2026-01-02"] }, "time_axis", {});
    expect(dated.hits).toEqual([]);
    expect(dated.measures.dateColumns).toBe(1);
  });
});
