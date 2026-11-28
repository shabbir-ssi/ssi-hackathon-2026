import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MissingColumnsError } from "@/lib/errors";
import { table } from "@/engine/cube/fixtures";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import { getPack, PACK_IDS, runPackAvailable } from "@/packs";
import { auditReplies, PAYABLES_CUBE } from "../../../evals/harness/audit-replies";
import { auditRecorded } from "../../../evals/harness/hr-snapshot-audit";
import {
  aiVerdict,
  decisionOf,
  domainQuestion,
  needsChoice,
  overrideDomain,
  primaryTable,
  rankPacks,
  userVerdict,
} from "./domain";

async function payablesFile(): Promise<Dataset> {
  const path = join(process.cwd(), "evals", "fixtures", "domains", "payables", "invoices.csv");
  return parseFile(new Uint8Array(readFileSync(path)), "invoices.csv");
}

const designs = (turns: { system: string }[]) =>
  turns.filter((t) => t.system.includes("Design a data cube")).length;

describe("the domain in an audit", () => {
  it("runs the analyst's pack when it differs from the first pick, even with required columns missing", async () => {
    const script = { pack: "payables", confidence: 0.95, verdict: "hr", cube: PAYABLES_CUBE };
    const { result, turns } = await auditRecorded(await payablesFile(), auditReplies(script));
    expect(result.domainVerdict).toEqual({
      pack: "hr",
      reasons: ["The column names match this kind of file."],
      firstPick: "payables",
      corrected: true,
      source: "ai",
    });
    expect(result.domain).toMatchObject({ pack: "hr", label: "HR", suggested: "payables", askUser: false });
    expect(result.domain.missing).toEqual(["Employee ID", "Hire date"]);
    // The HR pack's checks and metrics have no columns here: each is listed as not run, none is computed.
    expect(result.metrics).toEqual([]);
    expect(result.coverage?.notRun).toContainEqual({
      title: "Duplicate employee IDs",
      reason: "needs a column for: employee",
    });
    // The cube is designed again once, for the corrected domain.
    expect(designs(turns)).toBe(2);
  });

  it("never lowers an unsure first pick to Generic: where no one is asked, the analyst's domain runs, with one cube design", async () => {
    // The pipeline run here never pauses. A live run stops and asks at this confidence (§9 #40, audit.test.ts).
    const script = { pack: "payables", confidence: 0.2, cube: PAYABLES_CUBE };
    const { result, turns } = await auditRecorded(await payablesFile(), auditReplies(script));
    expect(result.domainVerdict).toMatchObject({ pack: "payables", corrected: false, source: "ai" });
    expect(result.domain).toMatchObject({ pack: "payables", confidence: 0.2, askUser: false });
    expect(result.metrics.length).toBeGreaterThan(0);
    expect(designs(turns)).toBe(1);
  });

  it("lets the user's pick replace the classifier's and the analyst's, and refuses it before any model call", async () => {
    const dataset = await payablesFile();
    const script = { pack: "generic", verdict: "hr", cube: PAYABLES_CUBE };
    const picked = await auditRecorded(dataset, auditReplies(script), { override: "payables" });
    expect(picked.result.domainVerdict).toEqual(userVerdict("payables"));
    expect(picked.result.domain).toMatchObject({ pack: "payables", overridden: true, confidence: 1 });
    expect(picked.turns.some((t) => t.system.includes("Decide which business domain"))).toBe(false);
    expect(designs(picked.turns)).toBe(1);

    let calls = 0;
    const count = () => {
      calls += 1;
      return {};
    };
    await expect(auditRecorded(dataset, count, { override: "hr" })).rejects.toThrow(MissingColumnsError);
    expect(calls).toBe(0);
  });
});

/**
 * T-47 (AC-47) and the amended AC-21: the domain is the AI's call. Code never changes it, not for a missing
 * column and not for low confidence; only the user's own choice replaces it.
 */
const invoices = table(
  "invoices",
  ["invoice_no", "vendor", "invoice_date", "amount"],
  [
    ["INV-1", "Acme", "2026-01-05", 100],
    ["INV-2", "Beta", "2026-01-06", 200],
  ],
);
const dataset: Dataset = { sha256: "x", format: "csv", tables: [invoices] };

describe("domain verdict", () => {
  it("shows the analyst's domain with its reasons when it agrees with the first pick", () => {
    const first = { pack: "payables" as const, confidence: 0.91, reasons: ["vendor"] };
    const verdict = aiVerdict(first, { pack: "payables", reasons: ["vendor and invoice_no columns"] });
    expect(verdict).toEqual({
      pack: "payables",
      reasons: ["vendor and invoice_no columns"],
      firstPick: "payables",
      corrected: false,
      source: "ai",
    });
    expect(decisionOf(verdict, first, invoices)).toMatchObject({ pack: "payables", askUser: false });
  });

  it("never lowers the analyst's domain to Generic for low confidence", () => {
    const first = { pack: "payables" as const, confidence: 0.2, reasons: [] };
    const verdict = aiVerdict(first, { pack: "payables", reasons: ["vendor"] });
    expect(decisionOf(verdict, first, invoices)).toMatchObject({
      pack: "payables",
      confidence: 0.2,
      askUser: false,
      overridden: false,
    });
  });

  it("never lowers it for a missing column: the pack runs and its checks are listed as not run", () => {
    const first = { pack: "hr" as const, confidence: 0.9, reasons: [] };
    const verdict = aiVerdict(first, { pack: "hr", reasons: ["it lists people"] });
    expect(decisionOf(verdict, first, invoices)).toMatchObject({
      pack: "hr",
      missing: ["Employee ID", "Hire date"],
      askUser: false,
    });
    const run = runPackAvailable(getPack("hr"), dataset, "invoices", "2026-11-28");
    expect(run.pack).toBe("hr");
    expect(run.checks).toEqual([]);
    expect(run.metrics).toEqual([]);
    const hr = getPack("hr");
    expect(run.notRun.map((n) => n.title)).toEqual([
      ...hr.checks.map((c) => c.title),
      ...hr.metrics.map((m) => m.label),
    ]);
    expect(run.notRun.every((n) => n.missing.length > 0)).toBe(true);
  });

  it("uses the analyst's domain when it differs from the first pick, and says it was corrected", () => {
    const first = { pack: "generic" as const, confidence: 0.4, reasons: ["unclear"] };
    const verdict = aiVerdict(first, { pack: "payables", reasons: ["a", "b", "c", "d"] });
    expect(verdict).toMatchObject({ pack: "payables", firstPick: "generic", corrected: true, source: "ai" });
    expect(verdict.reasons).toEqual(["a", "b", "c"]);
    expect(decisionOf(verdict, first, invoices)).toMatchObject({ pack: "payables", suggested: "generic" });
  });

  it("offers the picker only when the analyst itself finds no pack that fits", () => {
    const first = { pack: "payables" as const, confidence: 0.9, reasons: [] };
    const verdict = aiVerdict(first, { pack: "generic", reasons: ["no business columns"] });
    expect(decisionOf(verdict, first, invoices)).toMatchObject({
      pack: "generic",
      askUser: true,
      missing: [],
    });
  });

  it("lets a domain the user picks replace both, and still refuses it when required columns are missing", () => {
    expect(userVerdict("payables")).toEqual({
      pack: "payables",
      reasons: ["chosen by you"],
      firstPick: "payables",
      corrected: false,
      source: "user",
    });
    expect(decisionOf(userVerdict("payables"), null, invoices)).toMatchObject({
      pack: "payables",
      overridden: true,
    });
    expect(overrideDomain("payables", invoices)).toMatchObject({
      pack: "payables",
      overridden: true,
      confidence: 1,
    });
    expect(() => overrideDomain("hr", invoices)).toThrow(MissingColumnsError);
    expect(() => overrideDomain("hr", invoices)).toThrow(/Employee ID, Hire date/);
  });

  it("ranks every pack by column match, Generic last and always runnable (§9 #38)", () => {
    const ranked = rankPacks(invoices);
    expect(ranked.map((o) => o.id).sort()).toEqual([...PACK_IDS].sort());
    expect(ranked[0]).toMatchObject({ id: "payables", runnable: true, missing: [] });
    expect(ranked.at(-1)).toEqual({
      id: "generic",
      label: "Generic",
      signal: 0,
      missing: [],
      runnable: true,
    });
    const signals = ranked.slice(0, -1).map((o) => o.signal);
    expect(signals).toEqual([...signals].sort((a, b) => b - a));
    expect(ranked.find((o) => o.id === "hr")).toMatchObject({
      runnable: false,
      missing: ["Employee ID", "Hire date"],
    });
  });

  it("asks the user only when the first pick is unsure or Generic, never for missing columns (§9 #40)", () => {
    expect(needsChoice({ pack: "payables", confidence: 0.59, reasons: [] })).toBe(true);
    expect(needsChoice({ pack: "generic", confidence: 0.95, reasons: [] })).toBe(true);
    expect(needsChoice({ pack: "payables", confidence: 0.6, reasons: [] })).toBe(false);
    // HR's required columns are missing from this table: that is not a reason to ask (AC-47).
    expect(needsChoice({ pack: "hr", confidence: 0.9, reasons: [] })).toBe(false);
  });

  it("builds the question an unsure first pick asks, with the classifier's own reasons", () => {
    const first = { pack: "hr" as const, confidence: 0.4, reasons: ["names look like staff"] };
    // The missing columns are shown as information; they did not cause the question.
    expect(domainQuestion(first, invoices, 0.0051)).toEqual({
      suggested: "hr",
      suggestedLabel: "HR",
      confidence: 0.4,
      reasons: ["names look like staff"],
      missing: ["Employee ID", "Hire date"],
      spentUsd: 0.0051,
      options: rankPacks(invoices),
    });
    const generic = { pack: "generic" as const, confidence: 0.8, reasons: ["no business columns"] };
    expect(domainQuestion(generic, invoices, 0)).toMatchObject({ suggested: "generic", missing: [] });
  });

  it("centres the audit on the largest table", () => {
    const small = table("small", ["a"], [[1]]);
    expect(primaryTable([small, invoices, small])?.id).toBe("invoices");
  });
});
