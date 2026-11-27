import assert from "node:assert";
import { describe, expect, it } from "vitest";
import { parseFile } from "../parse";
import { buildDataCard, estimateTokens, maskedSamples } from "./card";
import { buildFactSheet, recordAgeDays } from "./fact-sheet";

const enc = (text: string) => new TextEncoder().encode(text);

const STAFF = [
  "employee_id,full_name,email,department,salary,hired,health_condition",
  "E1,Ana Ortiz,ana@example.com,Sales,52000,2021-03-01,asthma",
  "E2,Ben Cho,ben@example.com,Sales,48000,2022-07-15,",
  "E3,Cara Diaz,cara@example.com,Ops,,2023-01-09,",
  "E4,Dev Rao,dev@example.com,Ops,61000,2020-11-30,diabetes",
  "E4,Dev Rao,dev@example.com,Ops,61000,2020-11-30,diabetes",
].join("\n");

async function staffSheet() {
  return buildFactSheet(await parseFile(enc(STAFF), "staff.csv"));
}

describe("fact sheet", () => {
  it("measures completeness, validity, uniqueness and currency", async () => {
    const [table] = (await staffSheet()).tables;
    assert.ok(table);
    const col = (id: string) => table.columns.find((c) => c.column === id);
    expect(table.duplicateRows).toBe(1);
    expect(col("salary")?.completeness).toBeCloseTo(4 / 5, 12);
    expect(col("salary")?.numeric).toMatchObject({ min: 48000, max: 61000, sum: 222000 });
    expect(col("employee_id")?.isKey).toBe(false);
    expect(col("department")?.top[0]).toEqual({ value: "Ops", count: 3 });
    expect(table.latestRecord).toBe("2023-01-09");
  });

  it("counts values that do not parse as the column's type", async () => {
    const csv = [
      "id,amount",
      ...Array.from({ length: 40 }, (_, i) => `${i},${i === 7 ? "twelve" : i * 10}`),
    ].join("\n");
    const [table] = (await buildFactSheet(await parseFile(enc(csv), "t.csv"))).tables;
    const amount = table?.columns.find((c) => c.column === "amount");
    expect(amount?.physical).toBe("number");
    expect(amount?.validity).toBeCloseTo(39 / 40, 12);
    expect(table?.columns.find((c) => c.column === "id")?.isKey).toBe(true);
  });

  it("hashes the same file the same way every time", async () => {
    const [a, b] = await Promise.all([staffSheet(), staffSheet()]);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).toBe(b.hash);
  });

  it("states accuracy as a limit", async () => {
    expect((await staffSheet()).limits.join(" ")).toMatch(/Accuracy is not measured/);
  });

  it("computes record age against a caller-supplied date", () => {
    expect(recordAgeDays("2026-11-01", "2026-11-27T10:00:00Z")).toBe(26);
    expect(recordAgeDays(null, "2026-11-27")).toBeNull();
  });
});

describe("data card", () => {
  it("masks personal data and withholds special-category columns", async () => {
    const card = buildDataCard(await staffSheet());
    expect(card.text).not.toMatch(/ana@example\.com|Ana Ortiz|asthma|health_condition/);
    expect(card.text).toContain("masked");
    expect(card.withheld).toEqual(["health_condition"]);
    expect(card.text).toContain("1 special-category column(s) withheld.");
  });

  it("prunes wide tables to the columns in focus", async () => {
    const headers = Array.from({ length: 80 }, (_, i) => `c${i}`);
    const csv = [headers.join(","), headers.map((_, i) => i).join(",")].join("\n");
    const sheet = await buildFactSheet(await parseFile(enc(csv), "wide.csv"));
    const card = buildDataCard(sheet, { focus: ["c70", "c71"] });
    expect(card.pruned).toBe(78);
    expect(card.text).toContain("[c70]");
    expect(card.text).not.toContain("[c5]");
  });

  it("keeps within the token budget by dropping example values", async () => {
    const sheet = await staffSheet();
    const full = buildDataCard(sheet);
    const tight = buildDataCard(sheet, { maxTokens: full.tokens - 10 });
    expect(tight.tokens).toBeLessThan(full.tokens);
    expect(tight.tokens).toBe(estimateTokens(tight.text));
  });

  it("gives at most five masked samples and none for special columns", async () => {
    const [table] = (await staffSheet()).tables;
    const email = table?.columns.find((c) => c.column === "email");
    const health = table?.columns.find((c) => c.column === "health_condition");
    assert.ok(email && health);
    const values = Array.from({ length: 9 }, (_, i) => `p${i}@example.com`);
    const samples = maskedSamples(values, email);
    expect(samples).toHaveLength(5);
    expect(samples.join(" ")).not.toContain("@example.com");
    expect(maskedSamples(["asthma"], health)).toEqual([]);
  });
});
