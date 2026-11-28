import { describe, expect, it } from "vitest";
import { auditReplies } from "../../../evals/harness/audit-replies";
import { auditRecorded, loadSnapshot, snapshotScript } from "../../../evals/harness/hr-snapshot-audit";
import type { Turn } from "../../../evals/harness/recorded";
import type { Overrides } from "../../../evals/harness/typed-judge";
import type { Finding } from "@/engine/verify/findings";
import { claimFacts, precondition, sentencesOf } from "./audit-claims";

/** Step 9: applicability labels in stage 5 (T-39) and the claim check on the report in stage 6 (claim cases of T-31). */
const noul = (p: number) => ({ type: "noul" as const, noul: p });
const REPORT = "Write the audit report";
const SKEPTIC = "Act as a sceptical senior auditor";
const of = (turns: Turn[], task: string) => turns.filter((t) => t.system.includes(task));

async function snapshot(system1?: Overrides) {
  const { dataset, expected } = await loadSnapshot();
  return auditRecorded(dataset, auditReplies(snapshotScript(expected, { system1 })));
}

describe("applicability labels (T-39)", () => {
  it("knows which calls declare a precondition and the column each is about", () => {
    expect(precondition("benford", { table: "t", column: "debit" })).toEqual({
      check: "benford",
      column: "debit",
    });
    expect(precondition("modified_z", { table: "t", column: "pay" })).toEqual({
      check: "outliers",
      column: "pay",
    });
    expect(precondition("cross_field_rule", { rule: { kind: "round", column: "debit" } })).toEqual({
      check: "round",
      column: "debit",
    });
    expect(precondition("cross_field_rule", { rule: { kind: "compare", column: "a" } })).toBeNull();
    expect(precondition("duplicate_rows", { table: "t" })).toBeNull();
  });

  it.each([
    [0.9, "applies"],
    [0.1, "likely_not_applicable"],
  ])(
    "labels a flagged precondition check (applies = %s) and gives the Skeptic the label",
    async (p, label) => {
      const { result, turns } = await snapshot((_item, q) => (q === "applies" ? noul(p) : undefined));
      const gaps = result.findings.find((f) => f.tool === "id_gaps" && f.origin === "code");
      // The check ran and is shown either way: the label only describes it.
      expect(gaps).toMatchObject({ status: "proven", mark: "verified", applicability: label });
      expect(result.system1?.some((j) => j.job === "applicability" && j.subject === gaps?.id)).toBe(true);
      expect(of(turns, SKEPTIC)[0]?.prompt).toContain(`"applicability":"${label}"`);
    },
  );

  it("gives no label in the review band", async () => {
    const { result } = await snapshot();
    const gaps = result.findings.find((f) => f.tool === "id_gaps" && f.origin === "code");
    expect(gaps).toMatchObject({ status: "proven" });
    expect(gaps?.applicability).toBeUndefined();
  });
});

describe("the claim check's facts (§5.10.3, §9 #75)", () => {
  const finding = (i: number, severity: string, origin: "code" | "ai" = "code"): Finding => ({
    id: `f${i}`,
    callId: `c${i}`,
    tool: "constant_column",
    title: `Finding ${i}`,
    claim: `claim ${i}`,
    kind: "error",
    severity: severity as Finding["severity"],
    status: "proven",
    proposedBy: "code",
    hits: 1,
    where: [],
    origin,
    mark: "verified",
  });
  const coverage = { passed: 40, flagged: 12, notRun: [1, 2] };

  it("states the counts per severity and the AI's confirmed findings before the claims and the analysis lines", () => {
    const findings = [finding(1, "critical", "ai"), finding(2, "low"), finding(3, "low")];
    expect(claimFacts(findings, coverage, ["rows in the file: 724"])).toEqual([
      "Code ran 54 checks: 40 passed, 12 flagged, 2 could not run.",
      "3 findings were verified by code, 1 of them stated by the AI and confirmed by code; 0 AI results could not be confirmed.",
      "Verified findings of severity critical: 1.",
      "Verified findings of severity low: 2.",
      "critical: claim 1",
      "low: claim 2",
      "low: claim 3",
      "rows in the file: 724",
    ]);
  });

  it("keeps the eight most severe claims ahead of the analysis lines and stops at 20 lines", () => {
    const findings = Array.from({ length: 15 }, (_, i) => finding(i + 1, "medium"));
    const lines = ["rows in the file: 724", "columns in the file: 7", "empty cells in the file: 0"];
    const facts = claimFacts(findings, coverage, lines);
    expect(facts).toHaveLength(20);
    expect(facts.slice(3, 11)).toEqual(findings.slice(0, 8).map((f) => `medium: ${f.claim}`));
    expect(facts.slice(11, 14)).toEqual(lines);
  });
});

describe("the claim check on the report (T-31)", () => {
  it("splits the filled report into sentences", () => {
    expect(sentencesOf(["Two found. One is serious!", undefined, "Clean?"])).toEqual([
      "Two found.",
      "One is serious!",
      "Clean?",
    ]);
  });

  it("asks Sonnet to rewrite a report with a flagged sentence, and accepts a clean rewrite", async () => {
    let asked = 0;
    const flaggedOnce: Overrides = (item, q) => {
      if (item !== "sentence-1" || q !== "supported") return undefined;
      asked += 1;
      return noul(asked === 1 ? 0.1 : 0.9);
    };
    const { result, turns } = await snapshot(flaggedOnce);
    expect(of(turns, REPORT).map((t) => t.tier)).toEqual(["fast", "strong"]);
    expect(of(turns, REPORT)[1]?.prompt).toMatch(/claim check flagged/);
    expect(result.report).toMatchObject({ ok: true });
    expect(result.report.flagged).toBeUndefined();
  });

  it("shows a sentence still flagged after the rewrite as flagged by System 1", async () => {
    const cause: Overrides = (item, q) =>
      item === "sentence-1" && q === "claims_cause" ? noul(0.9) : undefined;
    const { result, turns } = await snapshot(cause);
    expect(of(turns, REPORT)).toHaveLength(2);
    expect(result.report.ok).toBe(true);
    expect(result.report.flagged).toEqual([result.report.headline]);
    expect(result.system1?.filter((j) => j.job === "claim").length).toBeGreaterThan(1);
  });
});
