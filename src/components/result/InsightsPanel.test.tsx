import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FailedCard } from "@/components/ask/FailedCard";
import { WITHHELD } from "@/engine/verify/notes";
import { InsightsPanel } from "./InsightsPanel";

/** The Audit tab's three AI sections and Ask's failed-question card, as the server renders them. */
describe("the AI's analysis, insights and data trends", () => {
  const html = renderToStaticMarkup(
    <InsightsPanel
      insights={{
        analysis: [
          {
            text: "The file holds 4,975 rows.",
            facts: [{ key: "file.rows", label: "rows in the file", value: 4975 }],
            mark: "grounded",
          },
        ],
        insights: [{ text: WITHHELD, facts: [], mark: "withheld" }],
        trends: [],
      }}
    />,
  );

  it("shows each section with its tooltip, every sentence and the facts with code's values", () => {
    for (const title of ["Analysis", "Insights", "Data trends"]) expect(html).toContain(`>${title}</h3>`);
    expect(html).toContain('aria-label="About the AI&#x27;s analysis"');
    expect(html).toContain("The file holds 4,975 rows.");
    expect(html).toContain("rows in the file: <span");
    expect(html).toContain(">4,975</span>");
    expect(html).toContain(WITHHELD);
    expect(html).toContain("The AI analyst gave no data trends.");
  });

  it("renders nothing for a result stored before the sections existed", () => {
    expect(renderToStaticMarkup(<InsightsPanel />)).toBe("");
  });

  it("keeps a failed question as a card with its reason", () => {
    const card = renderToStaticMarkup(
      <FailedCard
        failed={{ question: "Which order has the top discount?", reason: "Daily limit reached", at: 1 }}
      />,
    );
    expect(card).toContain("Which order has the top discount?");
    expect(card).toContain("Not answered: Daily limit reached.");
  });
});
