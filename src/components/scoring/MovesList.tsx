import { Check } from "lucide-react";
import { MOVES } from "./content";
import { EvidenceList } from "./EvidenceList";

/** The winning-moves checklist, each move with the evidence that it is done. */
export function MovesList() {
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
      {MOVES.map((m) => (
        <li key={m.title} className="flex gap-3 p-4">
          <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-accent" />
          <div className="space-y-1.5">
            <p className="font-medium">{m.title}</p>
            <EvidenceList items={m.evidence} />
          </div>
        </li>
      ))}
    </ul>
  );
}
