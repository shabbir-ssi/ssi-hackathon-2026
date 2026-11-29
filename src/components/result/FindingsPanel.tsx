import type { Finding } from "@/engine/verify/findings";
import { Badge, SEVERITY_TONE } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import type { AuditResult } from "@/server/workflows/audit";
import { AiReading } from "./AiReading";
import { ChecksRunCard } from "./ChecksRunCard";
import { InsightsPanel } from "./InsightsPanel";
import { loweredReason, rejectedReason, skepticLine } from "./skeptic-view";
import { findingSections } from "./summary-data";
import { Tip } from "./Tip";
import type { StepRow } from "./types";

/**
 * The Audit panel (spec §5.6, AC-57): the AI's reading first, then the findings code verified (the tick, the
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
  applies: "System 1: check applies",
  likely_not_applicable: "System 1: likely not applicable",
};

const APPLICABILITY_HELP =
  "Jev (or Claude in its place) read the check's precondition against this column; the Skeptic weighs the label";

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
          <span className="text-xs font-medium text-muted">
            What it means · AI interpretation by the Interpreter
          </span>
          <p>{f.meaning}</p>
        </div>
      ) : null}
      {f.fix ? (
        <p className="mt-1 text-sm">
          <span className="text-xs font-medium text-muted">Suggested fix (Interpreter): </span>
          {FIX_TEXT[f.fix.type] ?? f.fix.type}
          {f.fix.columns.length > 0 ? ` (${f.fix.columns.join(", ")})` : ""}
        </p>
      ) : null}
    </>
  );
}

function Applicability({ label }: { label?: string }) {
  if (!label) return null;
  return (
    <span title={APPLICABILITY_HELP}>
      <Badge tone="warn">{APPLICABILITY[label] ?? label}</Badge>
    </span>
  );
}

function Lowered({ f }: { f: Finding }) {
  const reason = loweredReason(f);
  if (!reason) return null;
  return (
    <p className="mt-1 text-xs text-muted">
      <span className="font-medium">Skeptic lowered the severity · AI: </span>
      {reason}
    </p>
  );
}

function VerifiedItem({ f }: { f: Finding }) {
  return (
    <li className="rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="code">✓ verified by code</Badge>
        {f.severity ? <Badge tone={SEVERITY_TONE[f.severity]}>{f.severity}</Badge> : null}
        <Applicability label={f.applicability} />
        <span className="text-xs text-muted">{f.title}</span>
      </div>
      <p className="mt-1.5">{f.claim}</p>
      <Where f={f} />
      <p className="mt-1 text-xs text-muted">
        Method <span className="font-mono">{f.tool}</span>
        {f.resultHash ? ` · evidence ${f.resultHash.slice(0, 12)}` : ""}
      </p>
      <Lowered f={f} />
      <Interpretation f={f} />
    </li>
  );
}

function RejectedItem({ f }: { f: Finding }) {
  return (
    <li className="rounded-md border border-line p-3">
      <Badge tone="neutral">rejected</Badge>
      <p className="mt-1.5 text-muted line-through">{f.claim}</p>
      <p className="mt-1 text-xs text-muted">
        Rejected by the Skeptic: {rejectedReason(f) || "no reason given"}
      </p>
    </li>
  );
}

interface Props {
  audit: AuditResult;
  steps: StepRow[];
  exportHref: string | null;
}

export function FindingsPanel({ audit, steps, exportHref }: Props) {
  const { ai, verified, rejected } = findingSections(audit.findings);
  const skeptic = skepticLine(audit.findings, steps);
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
      <InsightsPanel insights={audit.insights} />
      <section aria-labelledby="verified-title" className="space-y-2">
        <div className="flex items-center gap-1.5">
          <h3 id="verified-title" className="font-heading text-base font-semibold">
            Verified findings
          </h3>
          <Tip id="verifiedFindings" />
        </div>
        {skeptic ? (
          <p className="text-xs text-muted">
            {skeptic} <Tip id="skepticVotes" />
          </p>
        ) : null}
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
