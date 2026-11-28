import { describe, expect, it } from "vitest";
import { columns } from "../tools/fixtures";
import { runTool } from "../tools/registry";
import { severityOf } from "../verify/severity";

describe("cross_field_rule: implies", () => {
  const data = columns({
    education_level: [1, 3, 4, 5, 3, 2, null, 4],
    age: [18, 19, 30, 22, 21, 17, 16, null],
    grade: ["A", "B", "B", "A", "C", "B", "A", "B"],
  });
  const run = (rule: Record<string, unknown>) =>
    runTool(data, "cross_field_rule", { table: "t", rule: { kind: "implies", ...rule } });

  it("lists the rows where the first condition holds and the second does not", () => {
    const out = run({
      if: { column: "education_level", op: ">=", value: 3 },
      then: { column: "age", op: ">=", value: 21 },
    });
    expect(out.hits.map((h) => h.row)).toEqual([1]);
    expect(out.hits[0]).toMatchObject({ column: "age", value: 19, where: "line 3, age" });
    expect(out.hits[0]?.detail).toBe("education_level >= 3 but age is 19");
    expect(out.measures).toMatchObject({ rule: "implies", hits: 1 });
  });

  it("compares text values and skips cells that cannot be compared", () => {
    const out = run({
      if: { column: "grade", op: "==", value: "B" },
      then: { column: "age", op: ">", value: 18 },
    });
    expect(out.hits.map((h) => h.row)).toEqual([5]);
  });

  it("rejects a malformed condition before running", () => {
    expect(() =>
      run({ if: { column: "age", op: "~", value: 1 }, then: { column: "age", op: ">", value: 0 } }),
    ).toThrow(/invalid arguments/);
  });

  it("takes the default severity with the reach rule", () => {
    const output = { applicable: true, hits: [], measures: { hits: 1 } };
    expect(severityOf({ tool: "cross_field_rule", ruleKind: "implies", output, rows: 100 })).toBe("medium");
    expect(severityOf({ tool: "cross_field_rule", ruleKind: "implies", output, rows: 10 })).toBe("high");
  });
});
