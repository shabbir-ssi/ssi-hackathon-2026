import { describe, expect, it } from "vitest";
import { detectFormat } from "./signature";

const enc = (text: string) => new TextEncoder().encode(text);

describe("signature check (T-28)", () => {
  it("accepts files whose contents match their extension", () => {
    expect(detectFormat(enc("a,b\n1,2"), "x.csv")).toBe("csv");
    expect(detectFormat(enc('﻿[{"a":1}]'), "x.json")).toBe("json");
    expect(detectFormat(enc("<r/>"), "x.xml")).toBe("xml");
    expect(detectFormat(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]), "x.xlsx")).toBe("xlsx");
  });

  it("refuses a file disguised with the wrong extension", () => {
    expect(() => detectFormat(enc("<r/>"), "x.csv")).toThrow(/contents are not/);
    expect(() => detectFormat(enc("a,b"), "x.xlsx")).toThrow(/contents are not/);
  });

  it("refuses macro and legacy workbooks and unknown types", () => {
    expect(() => detectFormat(enc("x"), "book.xlsm")).toThrow(/macros/);
    expect(() => detectFormat(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), "old.xls")).toThrow(/not supported/);
    expect(() => detectFormat(enc("x"), "evil.exe")).toThrow(/Supported files/);
  });
});
