import type { ReactNode } from "react";

/**
 * The frame the row charts share (spec §5.6, hand-made SVG): one row per datum with its label on the left,
 * the row's own marks drawn by `mark`, and a screen-reader caption as the text equivalent.
 */
export function ChartRows<T extends { label: string }>({
  data,
  row,
  label,
  caption,
  mark,
}: {
  data: T[];
  row: number;
  label: string;
  caption: string;
  mark: (d: T) => ReactNode;
}) {
  return (
    <figure className="min-w-0">
      <svg viewBox={`0 0 320 ${data.length * row}`} className="h-auto w-full" role="img" aria-label={label}>
        {data.map((d, i) => (
          <g key={d.label} transform={`translate(0 ${i * row})`}>
            <text x="0" y={row - 9} className="fill-muted text-[10px]">
              {d.label.length > 18 ? `${d.label.slice(0, 17)}…` : d.label}
            </text>
            {mark(d)}
          </g>
        ))}
      </svg>
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}
