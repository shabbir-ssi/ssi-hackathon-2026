import type { Finding } from "@/engine/verify/findings";
import { Badge, SEVERITY_TONE } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import type { AuditResult } from "@/server/workflows/audit";
import { AiReading } from "./AiReading";
import { ChecksRunCard } from "./ChecksRunCard";
import { findingSections } from "./summary-data";
import { Tip } from "./Tip";

/**
 * The Findings panel (spec §5.6, AC-57): the AI's reading first, then the findings code verified (the tick, the
 * fact as code states it, what it means, a suggested fix), then the ones the Skeptic rejected, struck through
 * with the reason. The "checks run" card and the CSV export sit alongside.
 */
const FIX_TEXT: Record<string, string> = {
  drop_column: "Drop the column",
  merge_values: "Merge the spellings into one value",
  exclude_from_model: "Keep it out of any model or comparison",
  review_rows: "Have a person review the rows",
  recode_missing: "Recode the placeholders as empty",
};

const APPLICABILITY: Record<string, string> = {
  applies: "applies",
  likely_not_applicable: "likely not applicable",
};

function Where({ f }: { f: Finding }) {
  if (f.where.length === 0) return null;
  return (
    <p className="mt-1 text-xs break-words text-muted">
      Where: {f.where.slice(0, 6).join(" · ")}
      {f.hits > 6 ? ` · and ${(f.hits - 6).toLocaleString("en-US")} more` : ""}
    </p>
  );
}

function Interpretation({ f }: { f: Finding }) {
  return (
    <>
      {f.meaning ? (
        <div className="mt-2 text-sm">
          <span className="text-xs font-medium text-muted">What it means · AI interpretation</span>
          <p>{f.meaning}</p>
        </div>
      ) : null}
      {f.fix ? (
        <p className="mt-1 text-sm">
          <span className="text-xs font-medium text-muted">Suggested fix: </span>
          {FIX_TEXT[f.fix.type] ?? f.fix.type}
          {f.fix.columns.length > 0 ? ` (${f.fix.columns.join(", ")})` : ""}
        </p>
      ) : null}
    </>
  );
}

function VerifiedItem({ f }: { f: Finding }) {
  const applicability = (f as Finding & { applicability?: string }).applicability;
  return (
    <li className="rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="code">✓ verified by code</Badge>
        {f.severity ? <Badge tone={SEVERITY_TONE[f.severity]}>{f.severity}</Badge> : null}
        {applicability ? <Badge tone="warn">{APPLICABILITY[applicability] ?? applicability}</Badge> : null}
        <span className="text-xs text-muted">{f.title}</span>
      </div>
      <p className="mt-1.5">{f.claim}</p>
      <Where f={f} />
      <p className="mt-1 text-xs text-muted">
        Method <span className="font-mono">{f.tool}</span>
        {f.resultHash ? ` · evidence ${f.resultHash.slice(0, 12)}` : ""}
      </p>
      <Interpretation f={f} />
    </li>
  );
}

function RejectedItem({ f }: { f: Finding }) {
  return (
    <li className="rounded-md border border-line p-3">
      <Badge tone="neutral">rejected</Badge>
      <p className="mt-1.5 text-muted line-through">{f.claim}</p>
      <p className="mt-1 text-xs text-muted">Rejected by the Skeptic: {f.reason ?? "no reason given"}</p>
    </li>
  );
}

export function FindingsPanel({ audit, exportHref }: { audit: AuditResult; exportHref: string | null }) {
  const { ai, verified, rejected } = findingSections(audit.findings);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          The AI reads the file; code checks what it can and marks every result. Only ticked results carry a
          severity.
        </p>
        {exportHref ? (
          <a href={exportHref} className={buttonClass("secondary")}>
            Export CSV
          </a>
        ) : null}
      </div>
      <AiReading audit={audit} findings={ai} />
      <section aria-labelledby="verified-title" className="space-y-2">
        <div className="flex items-center gap-1.5">
          <h3 id="verified-title" className="font-heading text-base font-semibold">
            Verified findings
          </h3>
          <Tip id="verifiedFindings" />
        </div>
        {verified.length === 0 ? (
          <p className="rounded-md bg-accent-soft p-3 text-sm text-accent">
            Code found no problems in this file.
          </p>
        ) : (
          <ul className="space-y-2">
            {verified.map((f) => (
              <VerifiedItem key={f.id} f={f} />
            ))}
          </ul>
        )}
      </section>
      {rejected.length > 0 ? (
        <details className="rounded-md border border-line p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Rejected findings ({rejected.length}) <Tip id="rejectedFindings" />
          </summary>
          <ul className="mt-3 space-y-2">
            {rejected.map((f) => (
              <RejectedItem key={f.id} f={f} />
            ))}
          </ul>
        </details>
      ) : null}
      <ChecksRunCard audit={audit} />
    </div>
  );
}
