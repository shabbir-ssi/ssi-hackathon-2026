import { describe, expect, it } from "vitest";
import { table } from "../cube/fixtures";
import type { Dataset } from "../dataset/types";
import { output } from "../tools/types";
import { lowerOnly, severityOf } from "./severity";
import { verify } from "./verifier";

/** T-9 (AC-9): a finding whose tool call cannot be reproduced is rejected with a reason. */
const dataset: Dataset = {
  sha256: "x",
  format: "csv",
  tables: [
    table(
      "inv",
      ["invoice_no", "amount"],
      [
        ["A1", 10],
        ["A2", 20],
        ["A1", 30],
      ],
    ),
  ],
};

describe("verify", () => {
  it("proves a reproducible finding and hashes its evidence", async () => {
    const result = await verify(dataset, {
      id: "c1",
      tool: "key_uniqueness",
      title: "dups",
      args: { table: "inv", columns: ["invoice_no"] },
    });
    expect(result.status).toBe("proven");
    if (result.status === "proven") expect(result.resultHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects a call that finds nothing on re-run", async () => {
    const result = await verify(dataset, {
      id: "c2",
      tool: "key_uniqueness",
      title: "dups",
      args: { table: "inv", columns: ["amount"] },
    });
    expect(result).toMatchObject({ status: "rejected", reason: "re-running key_uniqueness found nothing" });
  });

  it("rejects a call that cannot run, naming why", async () => {
    const bad = await verify(dataset, {
      id: "c3",
      tool: "key_uniqueness",
      title: "x",
      args: { table: "nope", columns: ["a"] },
    });
    const na = await verify(dataset, {
      id: "c4",
      tool: "modified_z",
      title: "x",
      args: { table: "inv", column: "amount" },
    });
    expect(bad).toMatchObject({
      status: "rejected",
      reason: expect.stringMatching(/could not re-run key_uniqueness: .*table nope/),
    });
    expect(na).toMatchObject({
      status: "rejected",
      reason: expect.stringMatching(/does not apply: needs at least 10/),
    });
  });
});

describe("severity rubric", () => {
  const out = (hits: number) =>
    output(Array.from({ length: hits }, () => ({ table: "t", where: "x", detail: "d" })));

  it("follows spec §5.9.6", () => {
    expect(severityOf({ tool: "injection_scan", output: out(1), rows: 100 })).toBe("security");
    expect(severityOf({ tool: "benford", output: out(1), rows: 100 })).toBe("observation");
    expect(severityOf({ tool: "format_limit_truncation", output: out(1), rows: 100 })).toBe("critical");
    expect(
      severityOf({ tool: "cross_field_rule", ruleKind: "group_balance", output: out(1), rows: 100 }),
    ).toBe("critical");
    expect(severityOf({ tool: "key_uniqueness", output: out(1), rows: 100 })).toBe("high");
    expect(severityOf({ tool: "cross_field_rule", ruleKind: "compare", output: out(10), rows: 100 })).toBe(
      "high",
    );
    expect(severityOf({ tool: "cross_field_rule", ruleKind: "compare", output: out(1), rows: 100 })).toBe(
      "medium",
    );
    expect(severityOf({ tool: "cross_field_rule", ruleKind: "weekday", output: out(1), rows: 100 })).toBe(
      "low",
    );
  });

  it("lets the skeptic lower a severity but never raise it", () => {
    expect(lowerOnly("high", "medium")).toBe("medium");
    expect(lowerOnly("medium", "critical")).toBe("medium");
    expect(lowerOnly("security", "low")).toBe("security");
    expect(lowerOnly("low", null)).toBe("low");
  });
});
