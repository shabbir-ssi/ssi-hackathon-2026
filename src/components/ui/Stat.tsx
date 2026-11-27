import type { ReactNode } from "react";
import { CountUp } from "./CountUp";

/**
 * A labelled figure for the summary strip. A plain number counts up the first time it scrolls into view
 * (pass `countUp={false}` to keep it still); anything else — formatted strings, nodes — renders as given.
 */
export function Stat({
  label,
  value,
  hint,
  countUp = true,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  countUp?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-md border border-line bg-surface px-3 py-2.5">
      <div className="truncate text-xs text-muted">{label}</div>
      <div className="tabular mt-0.5 font-mono text-xl font-medium tracking-tight">
        {countUp && typeof value === "number" && Number.isFinite(value) ? <CountUp value={value} /> : value}
      </div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  );
}
