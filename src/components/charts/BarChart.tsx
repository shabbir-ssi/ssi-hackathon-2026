import { display } from "@/engine/grounding/grounding";
import { ChartRows } from "./ChartRows";

/** Horizontal bars, hand-made SVG (spec §5.6): labels left, values right, a screen-reader text alongside. */
export function BarChart({ data, label }: { data: { label: string; value: number }[]; label: string }) {
  const shown = data.slice(0, 12);
  const max = Math.max(...shown.map((d) => Math.abs(d.value)), 1);
  return (
    <ChartRows
      data={shown}
      row={26}
      label={label}
      caption={`${label}: ${shown.map((d) => `${d.label} ${display(d.value)}`).join("; ")}`}
      mark={(d) => (
        <>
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
        </>
      )}
    />
  );
}
