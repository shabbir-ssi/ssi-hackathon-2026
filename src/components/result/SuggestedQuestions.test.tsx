import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SuggestedQuestions } from "./SuggestedQuestions";

/** The AI analyst's own questions on the Data Analysis tab, as the server renders them. */
describe("the AI analyst's suggested questions", () => {
  const report = { questions: ["What is revenue by month?"] } as never;

  it("lists the analyst's questions, at most three", () => {
    const html = renderToStaticMarkup(
      <SuggestedQuestions audit={{ questions: ["Q1?", "Q2?", "Q3?", "Q4?"], report }} />,
    );
    expect(html).toContain(">Questions to explore</h3>");
    expect(html).toContain("<li>Q3?</li>");
    expect(html).not.toContain("Q4?");
  });

  it("falls back to the Reporter's questions for older results, and renders nothing without any", () => {
    expect(renderToStaticMarkup(<SuggestedQuestions audit={{ report }} />)).toContain(
      "<li>What is revenue by month?</li>",
    );
    expect(renderToStaticMarkup(<SuggestedQuestions audit={{ report: {} as never }} />)).toBe("");
  });
});
