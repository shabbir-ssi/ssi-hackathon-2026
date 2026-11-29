import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { display } from "@/engine/grounding/grounding";
import type { AiInsights, Fact, InsightItem } from "@/engine/facts/types";
import { Tip } from "./Tip";
import type { TipId } from "./tooltips";

/**
 * The AI analyst's analysis points, insights and data trends on the Audit tab (owner, 2026-11-29). Each item
 * shows its sentence, whose numbers code filled in, and the facts it rests on with the values code computed.
 */
const SECTIONS: { list: keyof AiInsights; title: string; tip: TipId; empty: string }[] = [
  {
    list: "analysis",
    title: "Analysis",
    tip: "aiAnalysisPoints",
    empty: "The AI analyst gave no analysis points.",
  },
  { list: "insights", title: "Insights", tip: "aiInsights", empty: "The AI analyst gave no insights." },
  { list: "trends", title: "Data trends", tip: "aiTrends", empty: "The AI analyst gave no data trends." },
];

const shownValue = (f: Fact) => (typeof f.value === "number" ? display(f.value) : f.value);

function Facts({ facts }: { facts: Fact[] }) {
  if (facts.length === 0) return null;
  return (
    <ul aria-label="Facts" className="mt-1.5 flex flex-wrap gap-1.5">
      {facts.map((f) => (
        <li key={f.key} className="rounded bg-sunken px-2 py-0.5 text-xs text-muted" title={f.key}>
          {f.label}: <span className="font-medium text-fg">{shownValue(f)}</span>
        </li>
      ))}
    </ul>
  );
}

function Item({ item }: { item: InsightItem }) {
  return (
    <li className="rounded-md border border-line p-3">
      {item.mark === "withheld" ? <Badge tone="warn">withheld</Badge> : null}
      <p className={item.mark === "withheld" ? "mt-1.5 text-muted" : ""}>{item.text}</p>
      <Facts facts={item.facts} />
    </li>
  );
}

export function InsightsPanel({ insights }: { insights?: AiInsights }) {
  if (!insights) return null;
  return (
    <>
      {SECTIONS.map((s) => (
        <Card key={s.list} title={s.title} tip={<Tip id={s.tip} />}>
          {insights[s.list].length === 0 ? (
            <p className="text-sm text-muted">{s.empty}</p>
          ) : (
            <ul aria-label={s.title} className="space-y-2 text-sm">
              {insights[s.list].map((item, i) => (
                <Item key={i} item={item} />
              ))}
            </ul>
          )}
        </Card>
      ))}
    </>
  );
}
