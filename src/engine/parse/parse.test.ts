import { strict as assert } from "node:assert";
import * as XLSX from "xlsx";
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

  it("parses XLSX keeping formulas, number formats, merged and hidden cells and named ranges", async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ["Year", "Revenue"],
      [2024, 100],
      [2025, 150],
      ["Total", null],
    ]);
    sheet.B4 = { t: "n", f: "SUM(B2:B3)", v: 250 };
    sheet["!merges"] = [XLSX.utils.decode_range("A5:B5")];
    sheet["!rows"] = [{}, {}, { hidden: true }];
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Model");
    book.Workbook = { Names: [{ Name: "Revenue", Ref: "Model!$B$2:$B$3" }] };
    const bytes = new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);

    const dataset = await parseFile(bytes, "model.xlsx");
    const [table] = dataset.tables;
    assert.ok(table);
    expect(dataset.formulas).toEqual([{ table: "Model", cell: "B4", text: "SUM(B2:B3)", cached: 250 }]);
    expect(dataset.sheetMeta?.[0]).toMatchObject({
      hiddenRows: [3],
      merged: ["A5:B5"],
      namedRanges: { Revenue: "Model!$B$2:$B$3" },
    });
    expect(locate(table, 0, 1)).toBe("Model!B2");
  });

  it("parses nested JSON into linked child tables", async () => {
    const json = JSON.stringify({
      orders: [
        {
          id: 1,
          customer: { name: "A Co" },
          lines: [
            { sku: "x", qty: 2 },
            { sku: "y", qty: 1 },
          ],
        },
        { id: 2, customer: { name: "B Co" }, lines: [{ sku: "z", qty: 5 }] },
      ],
    });
    const dataset = await parseFile(enc(json), "orders.json");
    const [orders, lines] = dataset.tables;
    assert.ok(orders && lines);
    expect(orders.columns.map((c) => c.header)).toEqual(["id", "customer.name"]);
    expect(lines).toMatchObject({
      id: "orders.lines",
      parentTable: "orders",
      parentRows: [0, 0, 1],
      rows: 3,
    });
    expect(col(lines, "qty")).toEqual([2, 1, 5]);
  });

  it("parses XML repeating elements, with attributes as columns", async () => {
    const xml = `<?xml version="1.0"?><hr><employee id="E1"><dept>Ops</dept><salary>50000</salary></employee><employee id="E2"><dept>Sales</dept><salary>61000</salary></employee></hr>`;
    const dataset = await parseFile(enc(xml), "hr.xml");
    const [table] = dataset.tables;
    assert.ok(table);
    expect(table.origin).toBe("/hr/employee");
    expect(table.columns.map((c) => c.header)).toEqual(["@id", "dept", "salary"]);
    expect(col(table, "salary")).toEqual([50000, 61000]);
  });

  it("gives the same content the same hash and changed content a different one", async () => {
    const a = await parseFile(enc("a,b\n1,2\n"), "x.csv");
    const b = await parseFile(enc("a,b\n1,2\n"), "x.csv");
    const c = await parseFile(enc("a,b\n1,3\n"), "x.csv");
    expect(a.sha256).toBe(b.sha256);
    expect(a.sha256).not.toBe(c.sha256);
  });
});
