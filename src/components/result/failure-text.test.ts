import { describe, expect, it } from "vitest";
import { failureText } from "./failure-text";

describe("failureText", () => {
  it("explains a cut-off reply and keeps the technical text", () => {
    const raw = "semantic_typer: No object generated: could not parse the response (finish: length)";
    expect(failureText(raw)).toEqual({
      summary:
        "An agent’s reply was cut off — this file may have too many columns. Try a smaller CSV or fewer columns.",
      detail: raw,
    });
  });

  it("explains a spending cap and a timeout", () => {
    expect(failureText("BudgetError: run cap $0.25 reached")).toEqual({
      summary: "The audit hit its spending cap before it could finish.",
      detail: "BudgetError: run cap $0.25 reached",
    });
    expect(failureText("reporter: the request timed out after 60000 ms").summary).toBe(
      "A model took too long to reply.",
    );
  });

  it("shows a short message as it is, with no details", () => {
    expect(failureText("the dataset has no tables")).toEqual({
      summary: "the dataset has no tables",
      detail: null,
    });
  });

  it("shows only the first line of a stack, with the rest in the details", () => {
    const raw = "Error: boom\n    at run (audit.ts:1:1)\n    at next (audit.ts:2:2)";
    expect(failureText(raw)).toEqual({ summary: "Error: boom", detail: raw });
  });

  it("shortens a very long line", () => {
    const raw = "x".repeat(400);
    const { summary, detail } = failureText(raw);
    expect(summary).toHaveLength(180);
    expect(summary.endsWith("…")).toBe(true);
    expect(detail).toBe(raw);
  });

  it("falls back when there is no message", () => {
    expect(failureText(undefined).summary).toBe("The audit failed for an unknown reason.");
    expect(failureText("  ").detail).toBeNull();
  });
});
