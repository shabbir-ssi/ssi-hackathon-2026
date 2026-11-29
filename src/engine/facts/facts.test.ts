import { describe, expect, it } from "vitest";
import { table } from "../cube/fixtures";
import { WITHHELD } from "../verify/notes";
import { buildFactBook, MAX_FACTS } from "./book";
import { citedFacts, insightTexts, settledInsights, settledQuestions } from "./items";
import { direction } from "./trends";
import type { Fact } from "./types";

/** The fact book the AI analyst cites (owner, 2026-11-29): every value is computed here, never by a model. */
const sales = table(
  "sales",
  ["order_no", "customer", "order_date", "revenue"],
  [
    ["SO-1", "Acme", "2026-01-05", 100],
    ["SO-2", "Acme", "2026-01-20", 300],
    ["SO-3", "Beta", "2026-02-03", 200],
    ["SO-4", "Cora", "2026-03-09", 400],
    ["SO-5", "Acme", "2026-03-15", 0],
  ],
);

const value = (book: Fact[], key: string) => book.find((f) => f.key === key)?.value;

describe("the fact book", () => {
  it("states the file, the monthly trend and the concentration, all computed by code", () => {
    const book = buildFactBook({
      table: sales,
      metrics: [{ id: "revenue", label: "Revenue", value: 1000 }],
      measure: "revenue",
    });
    expect(value(book, "file.rows")).toBe(5);
    expect(value(book, "metric.revenue")).toBe(1000);
    expect(value(book, "trend.months")).toBe(3);
    expect(value(book, "trend.first_month")).toBe("2026-01");
    expect(value(book, "trend.revenue.first")).toBe(400);
    expect(value(book, "trend.revenue.last")).toBe(400);
    expect(value(book, "trend.revenue.change_pct")).toBe(0);
    expect(value(book, "trend.revenue.low_month")).toBe("2026-02");
    expect(value(book, "trend.rows.peak")).toBe(2);
    expect(value(book, "revenue_by_customer.top")).toBe("Acme");
    expect(value(book, "revenue_by_customer.top_share_pct")).toBe(40);
    expect(value(book, "revenue_by_customer.top10_share_pct")).toBe(100);
    expect(book.every((f) => /^[A-Za-z0-9_.-]+$/.test(f.key))).toBe(true);
  });

  it("calls row-order and group figures patterns when there is no date column", () => {
    const t = table(
      "nodate",
      ["team", "score"],
      Array.from({ length: 12 }, (_, i) => [i % 2 ? "red" : "blue", i < 6 ? 10 : 20]),
    );
    const book = buildFactBook({ table: t });
    expect(book.some((f) => f.key.startsWith("trend."))).toBe(false);
    expect(value(book, "pattern.score.first_half_mean")).toBe(10);
    expect(value(book, "pattern.score.half_change_pct")).toBe(100);
    expect(book.find((f) => f.key === "pattern.score.first_half_mean")?.label).toMatch(/not time/);
  });

  it("never reads masked, special-category or withheld columns, and never names a small group under privacy", () => {
    const t = table(
      "people",
      ["dept", "pay"],
      [
        ["Ops", 10],
        ["Ops", 12],
        ["Lab", 30],
      ],
    );
    const hidden = buildFactBook({ table: t, hidden: new Set(["dept"]) });
    expect(hidden.some((f) => f.key.startsWith("dept"))).toBe(false);
    const masked = buildFactBook({
      table: { ...t, columns: t.columns.map((c) => ({ ...c, masked: true })) },
    });
    expect(masked.map((f) => f.key)).toEqual([
      "file.rows",
      "file.columns",
      "file.empty_cells",
      "file.empty_pct",
    ]);
    const privacy = buildFactBook({ table: t, privacy: true });
    expect(privacy.some((f) => f.key.endsWith(".top") && typeof f.value === "string")).toBe(false);
  });

  it("states the outcome rate and its highest and lowest groups", () => {
    const rows = Array.from({ length: 20 }, (_, i) => [
      i < 10 ? "north" : "south",
      i < 8 || i === 15 ? "yes" : "no",
    ]);
    const book = buildFactBook({
      table: table("o", ["region", "left"], rows),
      outcome: { column: "left", positive: "yes" },
    });
    expect(value(book, "outcome.rate_pct")).toBe(45);
    expect(value(book, "outcome.by_region.highest")).toBe("north");
    expect(value(book, "outcome.by_region.highest_rate_pct")).toBe(80);
    expect(value(book, "outcome.by_region.lowest_rate_pct")).toBe(10);
  });

  it("stays within its cap on a wide file and survives a single row or a single text column", () => {
    const headers = Array.from({ length: 80 }, (_, i) => `m_${i}`);
    const wide = table("wide", headers, [headers.map((_, i) => i), headers.map((_, i) => i * 2)]);
    expect(buildFactBook({ table: wide }).length).toBeLessThanOrEqual(MAX_FACTS);
    expect(buildFactBook({ table: table("one", ["a"], [["x"]]) }).length).toBeGreaterThanOrEqual(4);
  });

  it("never sums a grade, a rate or a level: without the pack's amount, only a measure a total suits", () => {
    const rows = Array.from({ length: 30 }, (_, i) => [`2026-0${(i % 3) + 1}-10`, (i % 5) + 1, 1000 + i * 7]);
    const book = buildFactBook({ table: table("staff", ["hire_date", "grade", "salary"], rows) });
    expect(book.some((f) => f.key.startsWith("trend.grade"))).toBe(false);
    expect(value(book, "trend.salary.first")).toBeGreaterThan(0);
  });

  it("reads a direction from the monthly slope", () => {
    const pts = (ys: number[]) => ys.map((value, i) => ({ month: `2026-0${i + 1}`, value }));
    expect(direction(pts([1, 2, 3]))).toBe("rising");
    expect(direction(pts([3, 2, 1]))).toBe("falling");
    expect(direction(pts([5, 5, 5]))).toBe("flat");
    expect(direction(pts([5]))).toMatch(/single month/);
  });
});

describe("settling the analyst's items", () => {
  const book: Fact[] = [
    { key: "file.rows", label: "rows in the file", value: 5 },
    { key: "metric.revenue", label: "Revenue", value: 1000 },
  ];
  const drafts = {
    analysis: [{ text: "The file holds {{file.rows}} rows.", facts: ["metric.revenue", "nope"] }],
    insights: [{ text: "Revenue was 999.", facts: ["metric.revenue"] }],
    trends: [],
  };

  it("fills placeholders from the facts, attaches the facts cited, and withholds an untraced number", () => {
    const texts = insightTexts(drafts, book);
    expect(texts.map((t) => t.id)).toEqual(["analysis.0", "insights.0"]);
    const settled = new Map([
      ["analysis.0", { text: "The file holds 5 rows.", withheld: false }],
      ["insights.0", { text: WITHHELD, withheld: true }],
    ]);
    const out = settledInsights(drafts, book, settled);
    expect(out.analysis[0]).toEqual({
      text: "The file holds 5 rows.",
      facts: [book[1], book[0]],
      mark: "grounded",
    });
    expect(out.insights[0]).toEqual({ text: WITHHELD, facts: [], mark: "withheld" });
    expect(citedFacts({ text: "{{file.rows}}", facts: [] }, book)).toEqual([book[0]]);
  });

  it("keeps at most three questions, never one that was withheld or asks the user for other data", () => {
    const qs = [
      "Which customer buys most?",
      "Can you upload last year's file?",
      "What is revenue by month?",
      "Q4?",
      "Extra?",
    ];
    const settled = new Map(qs.map((text, i) => [`q${i}`, { text, withheld: i === 3 }]));
    expect(settledQuestions(qs, settled)).toEqual([
      "Which customer buys most?",
      "What is revenue by month?",
      "Extra?",
    ]);
  });
});
