import { describe, expect, it } from "vitest";
import { MissingColumnsError } from "@/lib/errors";
import { table } from "@/engine/cube/fixtures";
import { PACK_IDS } from "@/packs";
import { decideDomain, domainQuestion, overrideDomain, primaryTable, rankPacks } from "./domain";

/** T-21 (AC-21): confidence floor, Generic fallback, override, and refusal on missing columns. */
const invoices = table(
  "invoices",
  ["invoice_no", "vendor", "invoice_date", "amount"],
  [
    ["INV-1", "Acme", "2026-01-05", 100],
    ["INV-2", "Beta", "2026-01-06", 200],
  ],
);

describe("domain decision", () => {
  it("accepts a confident choice whose columns are present", () => {
    expect(decideDomain({ pack: "payables", confidence: 0.91, reasons: ["vendor"] }, invoices)).toMatchObject(
      {
        pack: "payables",
        askUser: false,
      },
    );
  });

  it("runs Generic and asks the user below 0.6", () => {
    expect(decideDomain({ pack: "payables", confidence: 0.55, reasons: [] }, invoices)).toMatchObject({
      pack: "generic",
      suggested: "payables",
      askUser: true,
    });
  });

  it("falls back to Generic with the missing names when the chosen pack's columns are absent", () => {
    const decision = decideDomain({ pack: "hr", confidence: 0.9, reasons: [] }, invoices);
    expect(decision).toMatchObject({ pack: "generic", askUser: true, missing: ["Employee ID", "Hire date"] });
  });

  it("starts the user's chosen pack, or refuses it naming the missing columns", () => {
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

  it("builds the question an unsure decision asks, with the classifier's own reasons", () => {
    const decision = decideDomain(
      { pack: "hr", confidence: 0.9, reasons: ["names look like staff"] },
      invoices,
    );
    expect(domainQuestion(decision, invoices, 0.0051)).toMatchObject({
      suggested: "hr",
      suggestedLabel: "HR",
      confidence: 0.9,
      reasons: ["names look like staff"],
      missing: ["Employee ID", "Hire date"],
      spentUsd: 0.0051,
      options: rankPacks(invoices),
    });
  });

  it("centres the audit on the largest table", () => {
    const small = table("small", ["a"], [[1]]);
    expect(primaryTable([small, invoices, small])?.id).toBe("invoices");
  });
});
