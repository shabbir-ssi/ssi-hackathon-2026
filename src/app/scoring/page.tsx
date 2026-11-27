import type { Metadata } from "next";
import { CriteriaList } from "@/components/scoring/CriteriaList";
import { FilterGrid } from "@/components/scoring/FilterGrid";
import { MovesList } from "@/components/scoring/MovesList";
import { Section, SectionNav } from "@/components/marketing/Section";
import { PRODUCT } from "@/lib/product";

/** Scoring: how the app meets the judging criteria, with the app page or document that shows each claim. */
export const metadata: Metadata = { title: "Scoring" };

const NAV = [
  { id: "filter", title: "The filter" },
  { id: "criteria", title: "Five criteria" },
  { id: "moves", title: "Winning moves" },
];

export default function Scoring() {
  return (
    <div className="space-y-10">
      <header className="max-w-3xl space-y-3">
        <h1 className="font-heading text-3xl font-bold">How {PRODUCT.short} meets the judging criteria</h1>
        <p className="text-muted">
          Where a page in the app shows a claim, it is linked. Pending items are marked as pending.
        </p>
        <SectionNav items={NAV} />
      </header>
      <Section id="filter" title="The filter — every check" intro="Nine pass/fail checks.">
        <FilterGrid />
      </Section>
      <Section
        id="criteria"
        title="Five criteria, 1–10 each"
        intro="The evidence for each criterion. The scores are the judges' to give."
      >
        <CriteriaList />
      </Section>
      <Section id="moves" title="Winning moves" intro="What helps most, and where it is done.">
        <MovesList />
      </Section>
    </div>
  );
}
