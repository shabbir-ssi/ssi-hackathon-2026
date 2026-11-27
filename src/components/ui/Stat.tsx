import type { ReactNode } from "react";

/** A labelled figure for the summary strip. */
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-md bg-sunken px-3 py-2">
      <div className="truncate text-xs text-muted">{label}</div>
      <div className="tabular font-heading text-lg font-semibold">{value}</div>
      {hint ? <div className="truncate text-xs text-muted">{hint}</div> : null}
    </div>
  );
}
