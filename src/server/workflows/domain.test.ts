import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { table } from "@/engine/cube/fixtures";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import { getPack, runPackAvailable } from "@/packs";
import { auditReplies, SALES_CUBE } from "../../../evals/harness/audit-replies";
import { auditRecorded } from "../../../evals/harness/hr-snapshot-audit";
import { aiVerdict, decisionOf, primaryTable } from "./domain";

/** T-27 (AC-27): the domain is the AI analyst's call. Code never changes it and the audit never asks. */
async function ordersFile(): Promise<Dataset> {
  const path = join(process.cwd(), "samples", "sources", "sales-orders.csv");
  return parseFile(new Uint8Array(readFileSync(path)), "sales-orders.csv");
}

const designs = (turns: { system: string }[]) =>
  turns.filter((t) => t.system.includes("Design a data cube")).length;

describe("the domain in an audit", () => {
  it("runs the analyst's pack when it differs from the first pick, even with required columns missing", async () => {
    const script = { pack: "sales-orders", confidence: 0.95, verdict: "hr", cube: SALES_CUBE };
    const { result, turns } = await auditRecorded(await ordersFile(), auditReplies(script));
    expect(result.domainVerdict).toEqual({
      pack: "hr",
      reasons: ["The column names match this kind of file."],
      firstPick: "sales-orders",
      corrected: true,
      source: "ai",
    });
    expect(result.domain).toMatchObject({ pack: "hr", label: "HR", suggested: "sales-orders" });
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

  it("never pauses or lowers an unsure first pick: the analyst's domain runs, with one cube design", async () => {
    const script = { pack: "sales-orders", confidence: 0.4, cube: SALES_CUBE };
    const { result, turns } = await auditRecorded(await ordersFile(), auditReplies(script));
    expect(result.domainVerdict).toMatchObject({ pack: "sales-orders", corrected: false, source: "ai" });
    expect(result.domain).toMatchObject({ pack: "sales-orders", confidence: 0.4 });
    expect(result.metrics.length).toBeGreaterThan(0);
    expect(designs(turns)).toBe(1);
    expect(turns.some((t) => t.system.includes("Read the file as a senior data analyst"))).toBe(true);
  });

  it("runs a generic verdict with no pack, shown as Other data: basic checks, even after a Generic first pick", async () => {
    const script = { pack: "generic", confidence: 0.95, verdict: "generic", cube: SALES_CUBE };
    const { result, turns } = await auditRecorded(await ordersFile(), auditReplies(script));
    expect(result.domain).toMatchObject({ pack: "generic", label: "Other data: basic checks", missing: [] });
    expect(result.domainVerdict).toMatchObject({ pack: "generic", source: "ai" });
    // The every-file checks still ran; the analyst and the later agents were not skipped.
    expect(result.coverage?.flagged).toBeGreaterThan(0);
    expect(turns.some((t) => t.system.includes("Write the audit report"))).toBe(true);
  });
});

const orders = table(
  "orders",
  ["order_no", "customer", "order_date", "revenue"],
  [
    ["SO-1", "Acme", "2026-01-05", 100],
    ["SO-2", "Beta", "2026-01-06", 200],
  ],
);
const dataset: Dataset = { sha256: "x", format: "csv", tables: [orders] };

describe("domain verdict", () => {
  it("shows the analyst's domain with its reasons when it agrees with the first pick", () => {
    const first = { pack: "sales-orders" as const, confidence: 0.91, reasons: ["customer"] };
    const verdict = aiVerdict(first, { pack: "sales-orders", reasons: ["order_no and customer columns"] });
    expect(verdict).toEqual({
      pack: "sales-orders",
      reasons: ["order_no and customer columns"],
      firstPick: "sales-orders",
      corrected: false,
      source: "ai",
    });
    expect(decisionOf(verdict, first, orders)).toEqual({
      pack: "sales-orders",
      suggested: "sales-orders",
      confidence: 0.91,
      reasons: ["order_no and customer columns"],
      missing: [],
    });
  });

  it("never lowers the analyst's domain to generic for low confidence", () => {
    const first = { pack: "sales-orders" as const, confidence: 0.2, reasons: [] };
    const verdict = aiVerdict(first, { pack: "sales-orders", reasons: ["customer"] });
    expect(decisionOf(verdict, first, orders)).toMatchObject({ pack: "sales-orders", confidence: 0.2 });
  });

  it("never lowers it for a missing column: the pack runs and its checks are listed as not run", () => {
    const first = { pack: "hr" as const, confidence: 0.9, reasons: [] };
    const verdict = aiVerdict(first, { pack: "hr", reasons: ["it lists people"] });
    expect(decisionOf(verdict, first, orders)).toMatchObject({
      pack: "hr",
      missing: ["Employee ID", "Hire date"],
    });
    const run = runPackAvailable(getPack("hr"), dataset, "orders", "2026-11-28");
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

  it("uses the analyst's domain when it differs from the first pick, keeps three reasons, and says it was corrected", () => {
    const first = { pack: "generic" as const, confidence: 0.4, reasons: ["unclear"] };
    const verdict = aiVerdict(first, { pack: "sales-orders", reasons: ["a", "b", "c", "d"] });
    expect(verdict).toMatchObject({
      pack: "sales-orders",
      firstPick: "generic",
      corrected: true,
      source: "ai",
    });
    expect(verdict.reasons).toEqual(["a", "b", "c"]);
    expect(decisionOf(verdict, first, orders)).toMatchObject({ pack: "sales-orders", suggested: "generic" });
  });

  it("centres the audit on the largest table", () => {
    const small = table("small", ["a"], [[1]]);
    expect(primaryTable([small, orders, small])?.id).toBe("orders");
  });
});
