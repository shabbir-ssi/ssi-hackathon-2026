import { describe, expect, it } from "vitest";
import type { Finding } from "@/engine/verify/findings";
import {
  checkCounts,
  checksRun,
  findingFamily,
  findingSections,
  MARK_LABEL,
  planCounts,
  reportNote,
  severityGroups,
  share,
  topFindings,
  untickedAi,
} from "./summary-data";

let seq = 0;
const finding = (over: Partial<Finding>): Finding => {
  seq += 1;
  return {
    id: `f${seq}`,
    callId: `p${seq}`,
    tool: "key_uniqueness",
    title: `Finding ${seq}`,
    claim: "",
    kind: "error",
    severity: "low",
    status: "proven",
    proposedBy: "domain specialist",
    hits: 1,
    where: [],
    ...over,
  };
};

describe("severityGroups", () => {
  it("counts proven findings only, with security and critical in the high band", () => {
    const groups = severityGroups([
      finding({ severity: "critical" }),
      finding({ severity: "security", kind: "security" }),
      finding({ severity: "high" }),
      finding({ severity: "high", status: "rejected" }),
      finding({ severity: "medium" }),
      finding({ severity: "observation" }),
      finding({ severity: "observation" }),
    ]);
    expect(groups.map((g) => [g.id, g.count])).toEqual([
      ["high", 3],
      ["medium", 1],
      ["low", 0],
      ["observation", 2],
    ]);
  });
});

describe("topFindings", () => {
  it("orders proven findings by severity, then hits, and keeps three", () => {
    const top = topFindings([
      finding({ title: "obs", severity: "observation", hits: 99 }),
      finding({ title: "low-many", severity: "low", hits: 40 }),
      finding({ title: "high", severity: "high", hits: 2 }),
      finding({ title: "rejected-critical", severity: "critical", status: "rejected" }),
      finding({ title: "medium", severity: "medium", hits: 1 }),
    ]);
    expect(top.map((f) => f.title)).toEqual(["high", "medium", "low-many"]);
  });

  it("is empty when nothing is proven", () => {
    expect(topFindings([finding({ status: "rejected" })])).toEqual([]);
  });
});

describe("findingFamily", () => {
  it("maps a tool to its catalogue family, security first", () => {
    expect(findingFamily({ tool: "completeness", kind: "error" })).toBe("quality");
    expect(findingFamily({ tool: "modified_z", kind: "pattern" })).toBe("statistics");
    expect(findingFamily({ tool: "pay_gap", kind: "pattern" })).toBe("hr");
    expect(findingFamily({ tool: "key_uniqueness", kind: "error" })).toBe("integrity");
    expect(findingFamily({ tool: "injection_scan", kind: "security" })).toBe("security");
  });
});

describe("checkCounts and share", () => {
  it("counts checks run, flagged and required", () => {
    expect(
      checkCounts([
        { hits: 0, mandatory: true },
        { hits: 3, mandatory: true },
        { hits: 1, mandatory: false },
      ]),
    ).toEqual({ run: 3, flagged: 2, mandatory: 2 });
  });

  it("counts a whole plan from its per-tool totals, and from its calls on a result stored before them", () => {
    const calls = [
      { hits: 3, mandatory: true },
      { hits: 0, mandatory: true },
    ];
    const byTool = [
      { tool: "validity", planned: 1200, flagged: 1, notRun: 1 },
      { tool: "outliers", planned: 34, flagged: 0, notRun: 0 },
    ];
    expect(planCounts({ calls, byTool })).toEqual({ run: 1234, flagged: 1, mandatory: 1234 });
    expect(planCounts({ calls })).toEqual({ run: 2, flagged: 1, mandatory: 2 });
  });

  it("returns a percentage and is safe for an empty whole", () => {
    expect(share(1, 4)).toBe(25);
    expect(share(0, 0)).toBe(0);
  });
});

describe("the Findings panel's order and marks (T-57, AC-57)", () => {
  const ai = (mark: Finding["mark"], status: Finding["status"] = "rejected") =>
    finding({ origin: "ai", mark, status, severity: mark === "verified" ? "medium" : undefined });

  it("puts the AI's results first with every mark, then verified findings by severity, then rejected ones", () => {
    const sections = findingSections([
      finding({ title: "low", severity: "low", origin: "code", mark: "verified" }),
      ai("no_support"),
      finding({ title: "high", severity: "high", origin: "code", mark: "verified" }),
      finding({ title: "dropped", status: "rejected", origin: "code", reason: "skeptic: a code" }),
      ai("verified", "proven"),
      ai("not_checkable"),
      ai("withheld"),
    ]);
    expect(sections.ai.map((f) => f.mark)).toEqual(["no_support", "verified", "not_checkable", "withheld"]);
    expect(sections.verified.map((f) => f.title)).toEqual(["high", "low"]);
    expect(sections.rejected.map((f) => f.title)).toEqual(["dropped"]);
  });

  it("names every mark in plain words, and counts unticked AI results apart from severity", () => {
    expect(MARK_LABEL).toEqual({
      verified: "verified by code",
      not_checkable: "code could not check this",
      no_support: "code checked and found no support",
      withheld: "withheld: it stated a number code did not compute",
    });
    const findings = [ai("verified", "proven"), ai("no_support"), ai("not_checkable"), finding({})];
    expect(untickedAi(findings)).toBe(2);
    expect(severityGroups(findings).reduce((n, g) => n + g.count, 0)).toBe(2);
  });

  it("gives the checks-run card passed, flagged and not run with reasons, adding up to everything planned", () => {
    const notRun = [{ title: "Outliers in age", reason: "fewer than 20 distinct values" }];
    expect(checksRun({ passed: 40, flagged: 6, notRun })).toEqual({
      total: 47,
      passed: 40,
      flagged: 6,
      notRun,
    });
  });
});

describe("the summary's label (AC-31, step 9)", () => {
  it("says when code wrote the summary, or when System 1 still flags a sentence", () => {
    expect(reportNote({ byCode: true })).toBe("Summary written by code");
    expect(reportNote({ flagged: ["It caused churn."] })).toBe("Some sentences flagged by System 1");
    expect(reportNote({ flagged: [] })).toBeUndefined();
  });
});
