import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import { parseFile } from "../parse/index";
import { inspectXlsx } from "./xlsx";

/** A minimal "stored" zip with the given entries; `claimedSize` lets a test lie about expanded size. */
function zip(entries: { name: string; claimedSize?: number }[]): Uint8Array {
  const parts: number[] = [];
  const central: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  for (const entry of entries) {
    const name = [...new TextEncoder().encode(entry.name)];
    const offset = parts.length;
    parts.push(
      ...u32(0x04034b50),
      ...u16(20),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      ...u32(0),
      ...u32(0),
      ...u32(0),
      ...u16(name.length),
      ...u16(0),
      ...name,
    );
    central.push(
      ...u32(0x02014b50),
      ...u16(20),
      ...u16(20),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      ...u32(0),
      ...u32(0),
      ...u32(entry.claimedSize ?? 0),
      ...u16(name.length),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(offset),
      ...name,
    );
  }
  const start = parts.length;
  parts.push(
    ...central,
    ...u32(0x06054b50),
    0,
    0,
    0,
    0,
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(central.length),
    ...u32(start),
    ...u16(0),
  );
  return new Uint8Array(parts);
}

describe("XLSX safety (T-28)", () => {
  it("refuses a zip bomb by expanded size", () => {
    expect(() =>
      inspectXlsx(zip([{ name: "xl/worksheets/sheet1.xml", claimedSize: 60 * 1024 * 1024 }])),
    ).toThrow(/50 MB/);
  });

  it("refuses more than 1,000 zip entries", () => {
    expect(() => inspectXlsx(zip(Array.from({ length: 1001 }, (_, i) => ({ name: `f${i}` }))))).toThrow(
      /1,000/,
    );
  });

  it("refuses workbooks with macros", async () => {
    await expect(parseFile(zip([{ name: "xl/vbaProject.bin" }]), "book.xlsx")).rejects.toThrow(/macros/);
  });

  it("lists external links without following them", () => {
    expect(inspectXlsx(zip([{ name: "xl/externalLinks/externalLink1.xml" }])).externalLinks).toEqual([
      "xl/externalLinks/externalLink1.xml",
    ]);
  });

  it("reports external-link formulas as a notice", async () => {
    const sheet = XLSX.utils.aoa_to_sheet([["A"], [1]]);
    sheet.A2 = { t: "n", f: "[1]Other!A1", v: 1 };
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "S");
    const dataset = await parseFile(
      new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer),
      "b.xlsx",
    );
    expect(dataset.notices?.[0]).toMatch(/External links/);
  });
});
