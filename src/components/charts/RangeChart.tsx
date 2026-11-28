import { display } from "@/engine/grounding/grounding";
import { ChartRows } from "./ChartRows";

/**
 * Rates with their intervals, hand-made SVG (spec §5.6): one row per group, a bar for the rate and a line for
 * its 95% interval, all on a 0–100% scale, with a screen-reader text equivalent.
 */
export interface RangeDatum {
  label: string;
  /** 0–1. */
  value: number;
  low: number;
  high: number;
  n: number;
}

const pct = (v: number) => `${display(Math.round(v * 1000) / 10)}%`;
const x = (v: number) => 110 + Math.max(0, Math.min(1, v)) * 150;

export function RangeChart({ data, label }: { data: RangeDatum[]; label: string }) {
  const shown = data.slice(0, 20);
  const caption = shown
    .map((d) => `${d.label} ${pct(d.value)} (95% interval ${pct(d.low)}–${pct(d.high)}, n ${d.n})`)
    .join("; ");
  return (
    <ChartRows
      data={shown}
      row={24}
      label={label}
      caption={`${label}: ${caption}`}
      mark={(d) => (
        <>
          <rect
            x="110"
            y="6"
            height="10"
            rx="2"
            width={Math.max(1, x(d.value) - 110)}
            className="fill-model"
          />
          <line x1={x(d.low)} x2={x(d.high)} y1="11" y2="11" strokeWidth="1.5" className="stroke-fg" />
          <text x="316" y="15" textAnchor="end" className="tabular fill-fg font-mono text-[10px]">
            {pct(d.value)}
          </text>
        </>
      )}
    />
  );
}
