import type { ReactNode } from "react";
import { Tip } from "./Tip";

/**
 * Domain chip, headline and the Reporter's written summary, shown in full across the page (spec §5.6): the
 * summary, the clean-bill sentence, what System 1's claim check did, and any sentence it still flags.
 */
export function ResultHeading({
  chip,
  headline,
  summary,
  note,
  cleanBill,
  claimCheck,
  flagged = [],
}: {
  chip: ReactNode;
  headline: string;
  summary: string;
  /** A label on the summary: "Summary written by code" (AC-31) or "flagged by System 1" (§5.3). */
  note?: string;
  /** The Reporter's sentence on what code checked (coverage counts filled by code). */
  cleanBill?: string;
  /** One line on System 1's claim check of the report's sentences. */
  claimCheck?: string;
  /** Sentences still flagged by System 1's claim check after the one rewrite. */
  flagged?: string[];
}) {
  return (
    <div className="space-y-1.5">
      {chip}
      <div className="flex items-start gap-1.5">
        <h2 className="font-heading text-base leading-snug font-semibold text-balance sm:text-xl">
          {headline}
        </h2>
        <span className="flex h-6 items-center sm:h-7">
          <Tip id="resultHeading" />
        </span>
      </div>
      <section aria-label="Written summary" className="space-y-1 text-sm text-muted">
        <p>
          {note ? (
            <span className="mr-2 rounded bg-warn-soft px-1.5 py-0.5 text-xs text-fg">{note}</span>
          ) : null}
          {summary}
          {cleanBill ? ` ${cleanBill}` : ""} <Tip id="writtenSummary" />
        </p>
        {flagged.length > 0 ? (
          <ul className="space-y-1 text-xs">
            {flagged.map((sentence) => (
              <li key={sentence}>
                <span className="mr-1.5 rounded bg-warn-soft px-1 py-0.5 text-fg">flagged by System 1</span>
                {sentence}
              </li>
            ))}
          </ul>
        ) : null}
        {claimCheck ? <p className="text-xs">{claimCheck}</p> : null}
      </section>
    </div>
  );
}
