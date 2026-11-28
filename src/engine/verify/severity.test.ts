import { describe, expect, it } from "vitest";
import { DISCOVERY_TOOLS, type ToolName } from "../tools/types";
import { severityOf, type Severity } from "./severity";

const out = (hits: number) => ({ applicable: true, hits: [], measures: { hits } });
const at = (tool: ToolName, hits: number, rows = 1000) => severityOf({ tool, output: out(hits), rows });

/** The Severity column of each table in spec §5.9 (rubric §5.9.6). */
const DEFAULTS: Record<(typeof DISCOVERY_TOOLS)[number], Severity> = {
  constant_column: "low",
  hidden_nulls: "medium",
  duplicate_ignoring_id: "high",
  id_gaps: "low",
  functional_dependency: "low",
  threshold_dependency: "low",
  conditional_constant: "medium",
  arithmetic_identity: "high",
  noise_column: "observation",
  collinear_pair: "observation",
  outliers: "observation",
  class_balance: "low",
  group_rates: "observation",
  target_leakage: "high",
  time_axis: "low",
};

describe("severity of the discovery tools", () => {
  it.each(DISCOVERY_TOOLS.map((tool) => [tool, DEFAULTS[tool]] as const))(
    "%s defaults to %s",
    (tool, want) => {
      expect(at(tool, 1)).toBe(want);
    },
  );

  it("keeps the reach rule: a default Medium touching 5% of rows is High", () => {
    expect(at("hidden_nulls", 49)).toBe("medium");
    expect(at("hidden_nulls", 50)).toBe("high");
    expect(at("conditional_constant", 197, 1470)).toBe("high");
  });

  it("keeps statistical patterns as observations whatever their reach", () => {
    for (const tool of ["noise_column", "collinear_pair", "outliers", "group_rates"] as const)
      expect(at(tool, 900)).toBe("observation");
  });
});
