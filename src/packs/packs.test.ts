import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { table } from "@/engine/cube/fixtures";
import { parseFile } from "@/engine/parse";
import { headcountSnapshot, monthEnds } from "./hr/headcount";
import { getPack, mapRoles, PACK_IDS, PACKS, packSignal, runPackAvailable } from "./index";
import { snakeCase } from "./roles";

const FIXTURES = join(process.cwd(), "evals", "fixtures", "domains");
const fixture = async (pack: string, file: string) =>
  parseFile(new Uint8Array(readFileSync(join(FIXTURES, pack, file))), file);

describe("pack registry", () => {
  it("has every pack id and nothing else", () => {
    expect([...PACKS.keys()].sort()).toEqual([...PACK_IDS].sort());
    expect(() => getPack("crypto")).toThrow(/pack crypto/);
  });

  it("gives every metric a formula", () => {
    for (const pack of PACKS.values())
      for (const metric of pack.metrics) expect(metric.formula.length).toBeGreaterThan(3);
  });
});

describe("running a pack", () => {
  it("never refuses a table for missing columns: each check and metric it cannot run is listed with its needs", () => {
    const t = table("misc", ["name", "colour"], [["a", "red"]]);
    const run = runPackAvailable(
      getPack("sales-orders"),
      { sha256: "x", format: "csv", tables: [t] },
      "misc",
      "2026-11-27",
    );
    const pack = getPack("sales-orders");
    expect(run.checks).toEqual([]);
    expect(run.metrics).toEqual([]);
    expect(run.notRun.map((n) => n.title)).toEqual([
      ...pack.checks.map((c) => c.title),
      ...pack.metrics.map((m) => m.label),
    ]);
    expect(run.notRun.every((n) => n.missing.length > 0)).toBe(true);
  });

  it("runs each metric whose own columns are present, even when other roles of the pack are absent", () => {
    const t = table(
      "deals",
      ["orderID", "Discount", "Revenue"],
      [
        ["A-1", 5, 100],
        ["A-2", 0, 250],
      ],
    );
    const run = runPackAvailable(
      getPack("sales-orders"),
      { sha256: "x", format: "csv", tables: [t] },
      "deals",
      "2026-11-27",
    );
    expect(run.metrics.map((m) => [m.id, m.value])).toEqual([
      ["revenue", 350],
      ["orders", 2],
      ["aov", 175],
    ]);
    expect(run.checks.map((c) => c.title)).toEqual(["Discount outliers"]);
    expect(run.notRun.map((n) => n.title)).toContain("Month-on-month growth");
  });

  it("runs the generic pack on any table", () => {
    const t = table("misc", ["name", "colour"], [["a", "red"]]);
    const result = runPackAvailable(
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
    const dataset = await fixture("sales-orders", "orders.csv");
    const trimmed = {
      ...dataset,
      tables: dataset.tables.map((t) => ({ ...t, columns: t.columns.filter((c) => c.id !== "discount") })),
    };
    const result = runPackAvailable(getPack("sales-orders"), trimmed, "orders", "2026-06-30");
    expect(result.notRun.map((n) => n.title)).toContain("Discount outliers");
  });
});

describe("camelCase headers", () => {
  it("normalises camelCase, PascalCase and spaced names to snake_case", () => {
    expect(snakeCase("InvoiceDate")).toBe("invoice_date");
    expect(snakeCase("customerID")).toBe("customer_id");
    expect(snakeCase("Due Date")).toBe("due_date");
    expect(snakeCase("HTTPStatusCode")).toBe("http_status_code");
  });

  it("ranks sales orders first for an order file with camelCase headers", async () => {
    const csv = [
      "orderNumber,customerName,OrderDate,Quantity,UnitPrice,Revenue",
      "SO-1,Alder,2026-01-05,2,50,100",
      "SO-2,Birch,2026-01-06,1,60,60",
      "SO-3,Calder,2026-01-07,3,55,165",
    ].join("\n");
    const dataset = await parseFile(new TextEncoder().encode(csv), "orders.csv");
    const [t] = dataset.tables;
    if (!t) throw new Error("no table");
    const ranked = [...PACKS.values()].sort((a, b) => packSignal(b, t) - packSignal(a, t));
    expect(ranked[0]?.id).toBe("sales-orders");
    expect(Object.keys(mapRoles(getPack("sales-orders").roles, t))).toEqual(
      expect.arrayContaining(["order", "customer", "order_date", "amount"]),
    );
  });
});

describe("detection signal", () => {
  it.each([
    ["ledger", "journal.csv"],
    ["sales-orders", "orders.csv"],
    ["hr", "employees.csv"],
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
