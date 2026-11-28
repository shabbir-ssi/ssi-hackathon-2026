import { describe, expect, it } from "vitest";
import { table } from "../cube/fixtures";
import type { Dataset } from "../dataset/types";
import { checkAiFinding, claimText, withSettledClaim } from "./ai-findings";
import { severityTotals } from "./findings";
import { settledText, settleTexts, WITHHELD, type AiText } from "./notes";

/** T-41 (AC-41): an AI text with a number code did not compute is restated once, then withheld. */
const texts: AiText[] = [
  { id: "n1", text: "The rating scales have no labels." },
  { id: "a1", text: "{{hits}} ages look too low.", values: { hits: 9 } },
  { id: "n2", text: "About 40% of staff are in one division." },
  { id: "n3", text: "Roughly 12 columns look unused." },
];
const labels = ["q4_sales"];

describe("AI text and numbers", () => {
  it("passes clean texts without asking the agent again, filling their own placeholders", async () => {
    let asked = 0;
    const settled = await settleTexts(texts.slice(0, 2), labels, async () => {
      asked += 1;
      return new Map();
    });
    expect(asked).toBe(0);
    expect(settled.get("n1")).toEqual({ text: "The rating scales have no labels.", withheld: false });
    expect(settled.get("a1")).toEqual({ text: "9 ages look too low.", withheld: false });
  });

  it("asks once, only about the texts that failed, and keeps a clean restatement", async () => {
    const asks: { id: string; text: string }[][] = [];
    const settled = await settleTexts(texts, labels, async (failed) => {
      asks.push(failed);
      return new Map([
        ["n2", "A large share of staff are in one division."],
        ["n3", "About 12 columns look unused."],
      ]);
    });
    expect(asks).toHaveLength(1);
    expect(asks[0]?.map((t) => t.id)).toEqual(["n2", "n3"]);
    expect(settled.get("n2")).toEqual({
      text: "A large share of staff are in one division.",
      withheld: false,
    });
  });

  it("withholds a text whose number is still there, and never keeps the number", async () => {
    const settled = await settleTexts(
      texts,
      labels,
      async () => new Map([["n3", "About 12 columns look unused."]]),
    );
    expect(settled.get("n3")).toEqual({ text: WITHHELD, withheld: true });
    // Not restated at all: withheld too.
    expect(settled.get("n2")).toEqual({ text: WITHHELD, withheld: true });
    expect(WITHHELD).toBe("Withheld: it stated a number code did not compute.");
    expect([...settled.values()].map((s) => s.text).join(" ")).not.toMatch(/40|12/);
  });

  it("allows a number that is part of a column name, and only the placeholders offered", async () => {
    const mixed: AiText[] = [
      { id: "ok", text: "The q4_sales column looks seasonal." },
      { id: "bad", text: "{{total}} rows are affected.", values: { hits: 3 } },
    ];
    const settled = await settleTexts(mixed, labels, async () => new Map());
    expect(settled.get("ok")?.withheld).toBe(false);
    expect(settled.get("bad")).toEqual({ text: WITHHELD, withheld: true });
    expect(settledText(settled, "never-screened")).toEqual({ text: WITHHELD, withheld: true });
  });
});

const people = table(
  "people",
  ["person_id", "site"],
  [
    [1, "North"],
    [1, "North"],
    [2, "North"],
  ],
);
const dataset: Dataset = { sha256: "x", format: "csv", tables: [people] };
const check = { dataset, rows: 3, by: "AI analyst" };
const repeated = { tool: "key_uniqueness", args: { table: "people", columns: ["person_id"] } };

describe("AI results without a tick", () => {
  it("carry no severity and are left out of the severity totals", async () => {
    const ticked = await checkAiFinding("a1", { statement: "{{hits}} ids repeat.", call: repeated }, check);
    const unsupported = await checkAiFinding(
      "a2",
      {
        statement: "The site column may hold spelling variants.",
        call: { tool: "category_variants", args: { table: "people", column: "site" } },
      },
      check,
    );
    const unchecked = await checkAiFinding(
      "a3",
      { statement: "The sites may be out of date.", call: null },
      check,
    );
    expect([ticked.severity, unsupported.severity, unchecked.severity]).toEqual([
      "high",
      undefined,
      undefined,
    ]);
    expect(severityTotals([ticked, unsupported, unchecked])).toEqual({
      critical: 0,
      high: 1,
      medium: 0,
      low: 0,
      observation: 0,
      security: 0,
    });
  });

  it("fills {{hits}} only when code measured it", async () => {
    const ticked = await checkAiFinding("a1", { statement: "{{hits}} ids repeat.", call: repeated }, check);
    const unchecked = await checkAiFinding(
      "a2",
      { statement: "{{hits}} sites look stale.", call: null },
      check,
    );
    const settled = await settleTexts([claimText(ticked), claimText(unchecked)], [], async () => new Map());
    expect(settled.get("a1")?.text).toBe("1 ids repeat.");
    expect(settled.get("a2")?.text).toBe("some sites look stale.");
  });

  it("turns a ticked result whose statement kept its number into a withheld one, without the number", async () => {
    const ticked = await checkAiFinding("a1", { statement: "2 of 3 ids repeat.", call: repeated }, check);
    const settled = await settleTexts(
      [claimText(ticked)],
      [],
      async () => new Map([["a1", "2 ids repeat."]]),
    );
    const shown = withSettledClaim(ticked, settledText(settled, "a1"));
    expect(shown).toMatchObject({ mark: "withheld", status: "rejected", claim: WITHHELD, reason: WITHHELD });
    expect(shown.severity).toBeUndefined();
    expect(shown.checkedBy).toEqual(repeated);
    expect(severityTotals([shown]).high).toBe(0);
  });
});
