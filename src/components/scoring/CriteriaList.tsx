import { Card } from "@/components/ui/Card";
import { CRITERIA } from "./content";
import { EvidenceAnchor, EvidenceList } from "./EvidenceList";

/** The five scored criteria, each with its evidence and where to see it. No self-assigned scores. */
export function CriteriaList() {
  return (
    <ol className="grid gap-3 lg:grid-cols-2">
      {CRITERIA.map((c, i) => (
        <li key={c.title}>
          <Card
            className="h-full"
            title={`${i + 1}. ${c.title}`}
            aside={<span className="text-xs text-muted">{c.covers}</span>}
          >
            <EvidenceList items={c.evidence} />
            <p className="mt-3 text-sm text-muted">
              Where to see it: <EvidenceAnchor link={c.where} />
            </p>
          </Card>
        </li>
      ))}
    </ol>
  );
}
