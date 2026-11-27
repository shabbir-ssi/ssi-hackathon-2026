import { describe, expect, it } from "vitest";
import { display, ground } from "./grounding";

/** T-10 (AC-10): a report or answer with a number not traceable to a computed value is blocked. */
describe("grounding", () => {
  it("fills placeholders from computed values and passes", () => {
    const result = ground("{{f1.hits}} invoices were paid twice, worth {{f1.total}}.", {
      "f1.hits": 3,
      "f1.total": 12450.5,
    });
    expect(result).toMatchObject({
      ok: true,
      text: "3 invoices were paid twice, worth 12,450.5.",
      numbers: 2,
      traced: 2,
    });
  });

  it("blocks a number the model typed itself", () => {
    const result = ground("{{f1.hits}} invoices, about 40% of spend.", { "f1.hits": 3 });
    expect(result.ok).toBe(false);
    expect(result.untraced).toEqual(["40%"]);
  });

  it("blocks a placeholder with no computed value", () => {
    const result = ground("Total was {{f9.total}}.", {});
    expect(result).toMatchObject({ ok: false, untraced: ["{{f9.total}}"] });
  });

  it("allows numbers that are part of labels such as column headers", () => {
    expect(ground("Q4 2026 revenue was {{v}}.", { v: 10 }, ["Q4 2026 revenue"]).ok).toBe(true);
  });

  it("formats with grouping and limited decimals", () => {
    expect(display(1234567.891)).toBe("1,234,567.89");
    expect(display(0.123456)).toBe("0.1235");
  });

  it("treats ids like f4 or Q4 as labels, not numbers, and ignores a trailing comma", () => {
    const result = ground("Findings f4, f5 and f3 cover {{n}} rows, mostly in Q4.", { n: 12 });
    expect(result).toMatchObject({ ok: true, numbers: 1, traced: 1 });
    expect(ground("Totals were 1,250, then 3.", { a: 1250 }).untraced).toEqual(["3"]);
  });
});
