import { Badge } from "@/components/ui/Badge";
import type { DomainVerdict } from "@/server/workflows/domain";
import type { RoleReading } from "@/packs/role-readings";
import { BandChip } from "./BandChip";
import { Tip } from "./Tip";

/**
 * The domain chip (spec §5.6, AC-27, AC-57): the domain the AI analyst decided, marked "AI", with its reasons
 * and the roles it read (ticked when code's fit test passed). There is no control that changes the domain.
 */
interface Props {
  label: string;
  verdict?: DomainVerdict;
  roles?: RoleReading[];
  /** The first pick's label, shown when the analyst corrected it. */
  firstPickLabel?: string;
  /** System 1's first pick (stage 2): its band and who answered. */
  firstPick?: { label: string; band: string; byClaude: boolean };
}

function FirstPick({ pick, note }: { pick?: Props["firstPick"]; note: string }) {
  if (!pick) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted">
      first pick by {pick.byClaude ? "Claude (typed judge)" : "Jev"}: {pick.label}
      <BandChip band={pick.byClaude && pick.band === "act" ? "review" : pick.band} />
      {note}
      <Tip id="domainFirstPick" />
    </span>
  );
}

const verdictNote = (verdict?: DomainVerdict) =>
  verdict ? (verdict.corrected ? "· corrected by the AI analyst" : "· confirmed by the AI analyst") : "";

export function DomainChip({ label, verdict, roles = [], firstPickLabel, firstPick }: Props) {
  const corrected = Boolean(verdict?.corrected);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Domain:</span>
        <Badge tone="model">{label}</Badge>
        <Badge tone="neutral">AI analyst</Badge>
        <Tip id="domainChip" />
        {firstPick ? (
          <FirstPick pick={firstPick} note={verdictNote(verdict)} />
        ) : corrected && firstPickLabel ? (
          <span className="text-xs text-muted">corrected from the first pick, {firstPickLabel}</span>
        ) : null}
      </div>
      {verdict && verdict.reasons.length > 0 ? (
        <ul className="list-disc space-y-0.5 pl-5 text-muted">
          {verdict.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}
      {roles.length > 0 ? (
        <ul aria-label="Column roles" className="flex flex-wrap gap-1.5">
          {roles.map((r) => (
            <li key={`${r.role}:${r.column}`}>
              <Badge tone={r.verified ? "code" : "neutral"}>
                {r.verified ? "✓ " : ""}
                {r.role}: {r.column}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
