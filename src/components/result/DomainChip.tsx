import { Badge } from "@/components/ui/Badge";
import type { DomainVerdict } from "@/server/workflows/domain";
import type { RoleReading } from "@/packs/role-readings";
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
}

export function DomainChip({ label, verdict, roles = [], firstPickLabel }: Props) {
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Domain:</span>
        <Badge tone="model">{label}</Badge>
        <Badge tone="neutral">AI</Badge>
        <Tip id="domainChip" />
        {verdict?.corrected && firstPickLabel ? (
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
