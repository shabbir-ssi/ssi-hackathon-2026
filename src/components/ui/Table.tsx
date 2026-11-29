import type { ReactNode } from "react";

/** A data table that scrolls inside its own box, so the page never scrolls sideways. */
export interface Column<R> {
  key: string;
  label: string;
  numeric?: boolean;
  /** A tooltip beside the header label. */
  tip?: ReactNode;
  render?: (row: R) => ReactNode;
}

export function Table<R extends Record<string, unknown>>({
  columns,
  rows,
  caption,
  empty = "No rows.",
  wrap = false,
}: {
  columns: Column<R>[];
  rows: R[];
  caption?: string;
  empty?: string;
  /** Let long text wrap on wide screens; the box still scrolls on phones. */
  wrap?: boolean;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="max-w-full overflow-x-auto rounded-md border border-line">
      <table className={`w-full border-collapse text-sm ${wrap ? "min-w-3xl" : "min-w-max"}`}>
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="bg-sunken text-left text-xs text-muted">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`px-3 py-2 font-medium ${c.numeric ? "text-right" : ""}`}
              >
                {c.label}
                {c.tip ? <span className="ml-1 inline-flex align-middle">{c.tip}</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-line">
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={`px-3 py-2 align-top ${c.numeric ? "tabular text-right font-mono" : ""}`}
                >
                  {c.render ? c.render(row) : String(row[c.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
