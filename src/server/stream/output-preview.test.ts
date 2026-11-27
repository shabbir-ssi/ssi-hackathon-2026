import { describe, expect, it } from "vitest";
import { outputPreview, PREVIEW_CHARS } from "./output-preview";

describe("outputPreview", () => {
  it("pretty-prints a small output in full", () => {
    const preview = outputPreview({ pack: "ap", confidence: 0.9 });
    expect(preview).toEqual({
      text: '{\n  "pack": "ap",\n  "confidence": 0.9\n}',
      bytes: 39,
      truncated: false,
    });
  });

  it("cuts a large output at the cap and reports the full size in bytes", () => {
    const big = { rows: Array.from({ length: 2000 }, (_, i) => `row ${i} — ü`) };
    const preview = outputPreview(big);
    const full = JSON.stringify(big, null, 2);
    expect(preview?.truncated).toBe(true);
    expect(preview?.text).toHaveLength(PREVIEW_CHARS);
    expect(preview?.text).toBe(full.slice(0, PREVIEW_CHARS));
    expect(preview?.bytes).toBe(new TextEncoder().encode(full).length);
    expect(preview?.bytes).toBeGreaterThan(full.length);
  });

  it("takes a custom cap", () => {
    expect(outputPreview("abcdef", 4)).toEqual({ text: '"abc', bytes: 8, truncated: true });
  });

  it("has nothing for missing or unrepresentable outputs", () => {
    expect(outputPreview(null)).toBeUndefined();
    expect(outputPreview(undefined)).toBeUndefined();
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    expect(outputPreview(cycle)).toBeUndefined();
    expect(outputPreview(BigInt(1))).toBeUndefined();
  });
});
