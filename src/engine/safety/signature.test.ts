import { describe, expect, it } from "vitest";
import { CSV_ONLY_MESSAGE, detectFormat, isCsvFileName } from "./signature";

const enc = (text: string) => new TextEncoder().encode(text);

describe("signature check (T-28)", () => {
  it("accepts a CSV file, whatever the case of its extension", () => {
    expect(detectFormat(enc("a,b\n1,2"), "x.csv")).toBe("csv");
    expect(detectFormat(enc("﻿a,b\n1,2"), "X.CSV")).toBe("csv");
    expect(isCsvFileName("Book1.Csv")).toBe(true);
  });

  it("refuses every other file type with the CSV-only message (§9 #36)", () => {
    for (const name of ["book.xlsx", "book.xlsm", "old.xls", "data.json", "feed.xml", "evil.exe", "csv"]) {
      expect(() => detectFormat(enc("a,b"), name)).toThrow(CSV_ONLY_MESSAGE);
      expect(isCsvFileName(name)).toBe(false);
    }
  });

  it("refuses a workbook, XML or JSON file renamed to .csv", () => {
    expect(() => detectFormat(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]), "x.csv")).toThrow(
      /contents are not/,
    );
    expect(() => detectFormat(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), "x.csv")).toThrow(/contents are not/);
    expect(() => detectFormat(enc("<r/>"), "x.csv")).toThrow(/contents are not/);
    expect(() => detectFormat(enc('[{"a":1}]'), "x.csv")).toThrow(/contents are not/);
  });
});
