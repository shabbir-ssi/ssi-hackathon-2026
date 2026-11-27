import { strict as assert } from "node:assert";
import { describe, expect, it } from "vitest";
import { locate } from "../dataset/locate";
import type { Table } from "../dataset/types";
import { parseFile } from "./index";

const enc = (text: string) => new TextEncoder().encode(text);
const col = (table: Table, header: string) =>
  table.values[table.columns.findIndex((c) => c.header === header)];

describe("parseFile (T-1)", () => {
  it("parses CSV with typed columns and line provenance", async () => {
    const csv =
      'Invoice,Vendor,Amount,Date,Paid\nINV-1,Acme,"1,200.50",2025-01-03,true\nINV-2,Beta,300,2025-02-10,false\n';
    const dataset = await parseFile(enc(csv), "ap.csv");
    const [table] = dataset.tables;
    assert.ok(table);
    expect(dataset.format).toBe("csv");
    expect(table.columns.map((c) => c.physical)).toEqual(["string", "string", "number", "date", "boolean"]);
    expect(col(table, "Amount")).toEqual([1200.5, 300]);
    expect(locate(table, 1, 2)).toBe("line 3, Amount");
    expect(dataset.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses anything that is not a CSV file (§9 #36)", async () => {
    await expect(parseFile(enc("a,b\n1,2"), "model.xlsx")).rejects.toThrow(/Only CSV files are supported/);
    await expect(parseFile(enc('[{"a":1}]'), "orders.json")).rejects.toThrow(/Only CSV files/);
    await expect(parseFile(enc("<r/>"), "hr.xml")).rejects.toThrow(/Only CSV files/);
  });

  it("gives the same content the same hash and changed content a different one", async () => {
    const a = await parseFile(enc("a,b\n1,2\n"), "x.csv");
    const b = await parseFile(enc("a,b\n1,2\n"), "x.csv");
    const c = await parseFile(enc("a,b\n1,3\n"), "x.csv");
    expect(a.sha256).toBe(b.sha256);
    expect(a.sha256).not.toBe(c.sha256);
  });
});
