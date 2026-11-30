import { describe, expect, it } from "vitest";
import { rowsNote, verdictLabel } from "./verdict";

/** The verdict chip and the rows note (spec §5.6). */
describe("verdict chip", () => {
  it("labels each answer type", () => {
    expect(verdictLabel({ verdict: "answered" })).toBe("Answered by AI · SQL on your data");
    expect(verdictLabel({ verdict: "outside_file" })).toBe("Not in this file");
    expect(verdictLabel({ verdict: "not_answered" })).toBe("Not answered");
  });
});

describe("rows note", () => {
  const result = (n: number) => ({
    columns: ["order_id"],
    rows: Array.from({ length: n }, (_, i) => ({ order_id: `O${i}` })),
  });

  it("says 'showing N of M' when the query returned more rows than the table shows", () => {
    expect(rowsNote({ result: result(500), totalRows: 1204 })).toBe("Showing 500 of 1,204 rows.");
  });

  it("says nothing when every row is shown", () => {
    expect(rowsNote({ result: result(3), totalRows: 3 })).toBeNull();
    expect(rowsNote({ result: null })).toBeNull();
  });
});
