import { describe, expect, it } from "vitest";
import { table } from "./fixtures";
import { grainCandidates } from "./grain";
import { validateCube } from "./validate";
import type { CubeDefinition } from "./definition";

const journal = table(
  "gl",
  ["entry_no", "line_no", "account", "debit"],
  [
    ["JE1", 1, "6100", 417.43],
    ["JE1", 2, "2100", 0],
    ["JE2", 1, "6100", 50.5],
    ["JE2", 2, "2100", 0],
    // One journal line entered twice: identical in every column.
    ["JE2", 2, "2100", 0],
  ],
);

const def = (grain: string): CubeDefinition => ({
  table: "gl",
  grain,
  factType: "transaction",
  dimensions: [{ name: "account", column: "account" }],
  measures: [{ name: "debit", column: "debit", agg: "sum", additivity: "additive" }],
  metrics: [],
  groupingSets: [[], ["account"]],
});

describe("grain", () => {
  it("accepts a grain that repeats only on rows identical in every column", () => {
    expect(validateCube(def("entry_no, line_no"), journal)).toEqual([]);
  });

  it("rejects a grain that two different rows share", () => {
    expect(validateCube(def("entry_no"), journal)).toEqual([
      "grain (entry_no) is not unique: row 2 repeats an earlier row",
    ]);
  });

  it("offers the id-like pairs code tested, never an amount", () => {
    expect(grainCandidates(journal)).toEqual([
      ["entry_no", "line_no"],
      ["entry_no", "account"],
    ]);
  });
});
