"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Tip } from "./Tip";

/** Domain chip, headline, and the full written summary behind a disclosure so nothing is lost. */
export function ResultHeading({
  chip,
  headline,
  summary,
  note,
  flagged = [],
}: {
  chip: ReactNode;
  headline: string;
  summary: string;
  /** A label on the summary: "Summary written by code" (AC-31) or "flagged by System 1" (§5.3). */
  note?: string;
  /** Sentences still flagged by System 1's claim check after the one rewrite. */
  flagged?: string[];
}) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {chip}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded text-xs text-accent hover:underline"
        >
          {open ? "Hide the written summary" : "Read the written summary"}
          <ChevronDown aria-hidden className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      <div className="flex items-start gap-1.5">
        <h2 className="font-heading text-base leading-snug font-semibold text-balance sm:text-xl">
          {headline}
        </h2>
        <span className="flex h-6 items-center sm:h-7">
          <Tip id="resultHeading" />
        </span>
      </div>
      <p id={panel} hidden={!open} className="max-w-3xl pt-1 text-sm text-muted">
        {note ? (
          <span className="mr-2 rounded bg-warn-soft px-1.5 py-0.5 text-xs text-fg">{note}</span>
        ) : null}
        {summary}
      </p>
      {flagged.length > 0 ? (
        <ul hidden={!open} className="max-w-3xl space-y-1 pt-1 text-xs text-muted">
          {flagged.map((sentence) => (
            <li key={sentence}>
              <span className="mr-1.5 rounded bg-warn-soft px-1 py-0.5 text-fg">flagged by System 1</span>
              {sentence}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
