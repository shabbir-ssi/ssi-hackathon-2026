import { display } from "@/engine/grounding/grounding";

/** A small line chart for monthly series, hand-made SVG, with a text equivalent. */
export function LineChart({ data, label }: { data: { x: string; y: number }[]; label: string }) {
  const width = 320;
  const height = 140;
  const pad = 24;
  const ys = data.map((d) => d.y);
  const min = Math.min(...ys, 0);
  const max = Math.max(...ys, 1);
  const x = (i: number) => pad + (i / Math.max(1, data.length - 1)) * (width - 2 * pad);
  const y = (v: number) => height - pad - ((v - min) / (max - min || 1)) * (height - 2 * pad);
  const path = data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d.y).toFixed(1)}`).join(" ");
  return (
    <figure className="min-w-0">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={label}>
        <line x1={pad} x2={width - pad} y1={height - pad} y2={height - pad} className="stroke-line" />
        <path d={path} fill="none" strokeWidth="2" className="stroke-accent" />
        {data.map((d, i) => (
          <circle key={d.x} cx={x(i)} cy={y(d.y)} r="2.5" className="fill-accent" />
        ))}
        <text x={pad} y={height - 6} className="fill-muted text-[10px]">
          {data[0]?.x}
        </text>
        <text x={width - pad} y={height - 6} textAnchor="end" className="fill-muted text-[10px]">
          {data.at(-1)?.x}
        </text>
      </svg>
      <figcaption className="sr-only">
        {label}: {data.map((d) => `${d.x} ${display(d.y)}`).join("; ")}
      </figcaption>
    </figure>
  );
}
