import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { FILTER } from "./content";
import { EvidenceList } from "./EvidenceList";

/** The pass/fail filter: one card per check, a status badge, and the evidence behind it. */
export function FilterGrid() {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {FILTER.map((check) => (
        <li key={check.title}>
          <Card
            className="h-full"
            title={check.title}
            aside={<Badge tone={check.state === "passed" ? "code" : "warn"}>{check.badge}</Badge>}
          >
            <EvidenceList items={check.evidence} />
          </Card>
        </li>
      ))}
    </ul>
  );
}
