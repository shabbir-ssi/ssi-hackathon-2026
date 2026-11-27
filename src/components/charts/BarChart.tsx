import { display } from "@/engine/grounding/grounding";

/** Horizontal bars, hand-made SVG (spec §5.6): labels left, values right, a screen-reader table alongside. */
export function BarChart({ data, label }: { data: { label: string; value: number }[]; label: string }) {
  const shown = data.slice(0, 12);
  const max = Math.max(...shown.map((d) => Math.abs(d.value)), 1);
  const row = 26;
  return (
    <figure className="min-w-0">
      <svg viewBox={`0 0 320 ${shown.length * row}`} className="h-auto w-full" role="img" aria-label={label}>
        {shown.map((d, i) => (
          <g key={d.label} transform={`translate(0 ${i * row})`}>
            <text x="0" y="16" className="fill-muted text-[10px]">
              {d.label.length > 18 ? `${d.label.slice(0, 17)}…` : d.label}
            </text>
            <rect
              x="110"
              y="5"
              height="14"
              rx="2"
              width={Math.max(1, (Math.abs(d.value) / max) * 150)}
              className="fill-accent"
            />
            <text x="316" y="16" textAnchor="end" className="tabular fill-fg font-mono text-[10px]">
              {display(d.value)}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="sr-only">
        {label}: {shown.map((d) => `${d.label} ${display(d.value)}`).join("; ")}
      </figcaption>
    </figure>
  );
}
