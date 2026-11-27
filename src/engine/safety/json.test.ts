import { describe, expect, it } from "vitest";
import { parseFile } from "../parse/index";
import { jsonDepth, parseSafeJson } from "./json";

const enc = (text: string) => new TextEncoder().encode(text);

describe("JSON safety (T-3)", () => {
  it("throws on __proto__ keys and leaves Object.prototype untouched", () => {
    expect(() => parseSafeJson('[{"a":1,"__proto__":{"polluted":true}}]')).toThrow(/forbidden keys/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("throws on constructor.prototype keys", () => {
    expect(() => parseSafeJson('{"constructor":{"prototype":{"x":1}}}')).toThrow(/forbidden keys/);
  });

  it("rejects nesting deeper than 10", async () => {
    const deep = `${"[".repeat(11)}1${"]".repeat(11)}`;
    expect(jsonDepth(JSON.parse(deep))).toBe(11);
    await expect(parseFile(enc(deep), "x.json")).rejects.toThrow(/deeper than 10/);
  });

  it("reports invalid JSON clearly", () => {
    expect(() => parseSafeJson("{oops")).toThrow(/not valid JSON/);
  });
});
