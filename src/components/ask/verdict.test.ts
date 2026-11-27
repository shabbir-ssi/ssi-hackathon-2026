import { describe, expect, it } from "vitest";
import { verdictLabel } from "./verdict";

describe("verdictLabel", () => {
  it("names the key a one-path answer came from", () => {
    expect(verdictLabel({ verifiedBy: "one_path", path: "sql", interpretation: {} })).toBe(
      "Verified by one path (SQL query)",
    );
    expect(verdictLabel({ verifiedBy: "one_path", path: "plan", interpretation: {} })).toBe(
      "Verified by one path (metric plan)",
    );
  });

  it("infers the path for answers cached before it was recorded", () => {
    const sql = {
      verifiedBy: "one_path" as const,
      interpretation: { method: "SQL only: no catalogue metric" },
    };
    expect(verdictLabel(sql)).toBe("Verified by one path (SQL query)");
    expect(verdictLabel({ verifiedBy: "one_path", interpretation: { measure: "revenue" } })).toBe(
      "Verified by one path (metric plan)",
    );
  });

  it("adds nothing to the other verdicts", () => {
    expect(verdictLabel({ verifiedBy: "two_keys", interpretation: {} })).toBe("Verified by two keys");
    expect(verdictLabel({ verifiedBy: "refused", interpretation: {} })).toBe("Refused");
  });
});
