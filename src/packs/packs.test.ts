import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MissingColumnsError } from "@/lib/errors";
import { table } from "@/engine/cube/fixtures";
import { parseFile } from "@/engine/parse";
import { headcountSnapshot, monthEnds } from "./hr/headcount";
import { getPack, mapRoles, missingRoles, PACK_IDS, PACKS, packSignal, runPack } from "./index";
import { snakeCase } from "./roles";

const FIXTURES = join(process.cwd(), "evals", "fixtures", "domains");
const fixture = async (pack: string, file: string) =>
  parseFile(new Uint8Array(readFileSync(join(FIXTURES, pack, file))), file);

describe("pack registry", () => {
  it("has every pack id and nothing else", () => {
    expect([...PACKS.keys()].sort()).toEqual([...PACK_IDS].sort());
    expect(() => getPack("crypto")).toThrow(/pack crypto/);
  });

  it("gives every pack five suggested questions and a formula for every metric", () => {
    for (const pack of PACKS.values()) {
      expect(pack.questions).toHaveLength(5);
      for (const metric of pack.metrics) expect(metric.formula.length).toBeGreaterThan(3);
    }
  });
});

describe("running a pack", () => {
  it("refuses a table missing required columns and names them (AC-21)", () => {
    const t = table("misc", ["name", "colour"], [["a", "red"]]);
    const run = () =>
      runPack(getPack("payables"), { sha256: "x", format: "csv", tables: [t] }, "misc", "2026-11-27");
    expect(run).toThrow(MissingColumnsError);
    expect(run).toThrow(/Invoice number, Vendor, Invoice date, Amount/);
  });

  it("counts person-days over 24 hours, summing a person's entries for the day", async () => {
    const file = join(process.cwd(), "samples", "sources", "timesheets.csv");
    const dataset = await parseFile(new Uint8Array(readFileSync(file)), "timesheets.csv");
    const [t] = dataset.tables;
    if (!t) throw new Error("no table");
    const run = runPack(getPack("projects"), dataset, t.id, "2026-11-27");
    expect(run.metrics.find((m) => m.id === "person_days_over_24h")?.value).toBe(1);
    // The one planted Saturday entry (Fay Lin, 2026-10-03, 6 hours).
    expect(run.metrics.find((m) => m.id === "weekend_hours")?.value).toBe(6);
  });

  it("runs the generic pack on any table", () => {
    const t = table("misc", ["name", "colour"], [["a", "red"]]);
    const result = runPack(
      getPack("generic"),
      { sha256: "x", format: "csv", tables: [t] },
      "misc",
      "2026-11-27",
    );
    expect(result.metrics.map((m) => [m.id, m.value])).toEqual([
      ["rows", 1],
      ["columns", 2],
    ]);
  });

  it("lists checks it could not run instead of dropping them", async () => {
    const dataset = await fixture("sales-pipeline", "pipeline.csv");
    const trimmed = {
      ...dataset,
      tables: dataset.tables.map((t) => ({ ...t, columns: t.columns.filter((c) => c.id !== "close_date") })),
    };
    const result = runPack(getPack("sales-pipeline"), trimmed, "pipeline", "2026-06-30");
    expect(result.notRun.map((n) => n.title)).toContain("Stage dates out of order");
  });
});

describe("camelCase headers", () => {
  it("normalises camelCase, PascalCase and spaced names to snake_case", () => {
    expect(snakeCase("InvoiceDate")).toBe("invoice_date");
    expect(snakeCase("customerID")).toBe("customer_id");
    expect(snakeCase("Due Date")).toBe("due_date");
    expect(snakeCase("HTTPStatusCode")).toBe("http_status_code");
  });

  it("ranks receivables first for an invoice file with camelCase headers (seen on production)", async () => {
    const csv = [
      "countryCode,customerID,invoiceNumber,InvoiceDate,DueDate,InvoiceAmount,Disputed,SettledDate,DaysLate",
      "391,0379-NEVHP,0000611365,2013-01-02,2013-02-01,55.94,No,2013-01-15,0",
      "406,8976-AMJEO,0000901522,2013-01-26,2013-02-25,61.74,Yes,2013-02-04,0",
      "391,2820-XGXSB,0004683869,2013-07-03,2013-08-02,65.88,No,2013-07-08,0",
    ].join("\n");
    const dataset = await parseFile(new TextEncoder().encode(csv), "receivables.csv");
    const [t] = dataset.tables;
    if (!t) throw new Error("no table");
    const ranked = [...PACKS.values()].sort((a, b) => packSignal(b, t) - packSignal(a, t));
    expect(ranked[0]?.id).toBe("receivables");
    expect(missingRoles(getPack("receivables"), mapRoles(getPack("receivables").roles, t))).toEqual([]);
  });
});

describe("detection signal", () => {
  it.each([
    ["ledger", "journal.csv"],
    ["payables", "invoices.csv"],
    ["receivables", "ar.csv"],
    ["sales-orders", "orders.csv"],
    ["sales-pipeline", "pipeline.csv"],
    ["hr", "employees.csv"],
    ["projects", "timesheets.csv"],
  ])("ranks %s first for its own file", async (id, file) => {
    const dataset = await fixture(id, file);
    const [t] = dataset.tables;
    if (!t) throw new Error("no table");
    const ranked = [...PACKS.values()].sort((a, b) => packSignal(b, t) - packSignal(a, t));
    expect(ranked[0]?.id).toBe(id);
  });
});

describe("HR headcount snapshot", () => {
  it("lists the 12 month-ends ending with the as-of month", () => {
    const ends = monthEnds("2026-06-30");
    expect(ends[0]).toBe("2025-07-31");
    expect(ends.at(-1)).toBe("2026-06-30");
    expect(monthEnds("2026-06-15").at(-1)).toBe("2026-06-15");
  });

  it("derives a month × department table from the employee list", async () => {
    const dataset = await fixture("hr", "employees.csv");
    const [t] = dataset.tables;
    if (!t) throw new Error("no table");
    const pack = getPack("hr");
    const map = Object.fromEntries(
      pack.roles.flatMap((r) => (t.columns.some((c) => c.id === r.id) ? [[r.id, r.id]] : [])),
    );
    const snapshot = headcountSnapshot({
      dataset,
      table: t,
      map: { ...map, employee: "employee_id" },
      asOf: "2026-06-30",
    });
    expect(snapshot.columns.map((c) => c.id)).toEqual(["month", "department", "headcount"]);
    expect(snapshot.values[0]?.slice(-2)).toEqual(["2026-06-30", "2026-06-30"]);
  });
});
