import { Badge } from "@/components/ui/Badge";
import { BAND_HELP, BAND_LABEL } from "./badges";
import { Tip } from "./Tip";

/**
 * System 1's band chip (spec §5.3 "Band chip", §5.10.5) with its meaning as a tooltip, and the one-line legend
 * that explains the three bands where the chips appear (a tooltip alone never reaches a phone).
 */
export function BandChip({ band, count }: { band: string; count?: number }) {
  const help = BAND_HELP[band];
  return (
    <span title={help ? `${BAND_LABEL[band] ?? band}: ${help}` : undefined}>
      <Badge tone="warn">
        {count === undefined ? "" : `${count} `}
        {BAND_LABEL[band] ?? band}
      </Badge>
    </span>
  );
}

export function BandLegend() {
  return (
    <ul
      aria-label="What the System 1 chips mean"
      className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"
    >
      <li>
        <Badge tone="warn">System 1</Badge> Jev, TypeSafe&apos;s fast typed model
      </li>
      {(["act", "review", "hand_off"] as const).map((b) => (
        <li key={b}>
          <BandChip band={b} /> {BAND_HELP[b]}
        </li>
      ))}
      <li className="flex items-center">
        <Tip id="bandLegend" />
      </li>
    </ul>
  );
}
