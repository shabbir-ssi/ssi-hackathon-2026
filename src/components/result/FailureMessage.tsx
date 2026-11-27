import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { failureText } from "./failure-text";
import { usd } from "./types";

/**
 * Why an audit didn't finish, in plain words, with the technical text folded away, what it spent, and what
 * to do next (live view and result page).
 */
export function FailureMessage({ error, spentUsd }: { error: string | null | undefined; spentUsd?: number }) {
  const { summary, detail } = failureText(error);
  const spent = spentUsd === undefined ? "" : `It spent ${usd(spentUsd)} on AI before it stopped; `;
  return (
    <div className="space-y-2.5">
      <p className="flex items-start gap-2 font-heading text-base leading-snug text-fg sm:text-lg">
        <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-bad" />
        <span>This audit didn’t finish: {summary}</span>
      </p>
      <p className="tabular text-xs text-muted">
        {spent}
        {spent ? "the" : "The"} unused budget was released.
      </p>
      {detail ? (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none hover:text-fg">Technical detail</summary>
          <pre className="mt-1.5 max-h-48 overflow-auto rounded bg-surface/70 p-2 font-mono text-[11px] break-words whitespace-pre-wrap text-fg">
            {detail}
          </pre>
        </details>
      ) : null}
      <div className="flex flex-wrap gap-2 pt-1">
        <Link href="/" className={buttonClass("primary")}>
          Try again
        </Link>
        <Link href="/" className={buttonClass("secondary")}>
          Try a smaller file
        </Link>
      </div>
    </div>
  );
}
