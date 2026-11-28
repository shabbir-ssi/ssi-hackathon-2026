import type { Finding } from "@/engine/verify/findings";
import { Badge, SEVERITY_TONE } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";

/** Proven findings by severity with method, where and proof; rejected ones below, struck through, with why. */
const ORDER = ["critical", "security", "high", "medium", "low", "observation"];

const proofText = (f: Finding) =>
  f.status === "rejected"
    ? f.reason
    : `re-run by the verifier · evidence ${f.resultHash?.slice(0, 12) ?? "—"}${f.reason ? ` · ${f.reason}` : ""}`;

function Proof({ f }: { f: Finding }) {
  return (
    <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs text-muted sm:grid-cols-[auto_1fr]">
      <dt>Method</dt>
      <dd className="font-mono">{f.tool}</dd>
      {f.where.length > 0 ? (
        <>
          <dt>Where</dt>
          <dd className="break-words">
            {f.where.slice(0, 6).join(" · ")}
            {f.hits > 6 ? ` · and ${f.hits - 6} more` : ""}
          </dd>
        </>
      ) : null}
      <dt>{f.status === "rejected" ? "Why rejected" : "Proof"}</dt>
      <dd className="break-words">{proofText(f)}</dd>
      <dt>Proposed by</dt>
      <dd>{f.proposedBy}</dd>
    </dl>
  );
}

function FindingItem({ f }: { f: Finding }) {
  const rejected = f.status === "rejected";
  return (
    <li className="rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={rejected || !f.severity ? "neutral" : SEVERITY_TONE[f.severity]}>
          {rejected ? "rejected" : f.severity}
        </Badge>
        <span className="text-xs text-muted">{f.title}</span>
      </div>
      <p className={`mt-1.5 ${rejected ? "text-muted line-through" : ""}`}>{f.claim}</p>
      <Proof f={f} />
    </li>
  );
}

export function FindingsPanel({ findings, exportHref }: { findings: Finding[]; exportHref: string | null }) {
  const proven = findings
    .filter((f) => f.status === "proven")
    .sort((a, b) => ORDER.indexOf(a.severity ?? "") - ORDER.indexOf(b.severity ?? ""));
  const rejected = findings.filter((f) => f.status === "rejected");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          Every finding below was re-run by code before it was shown. Severity follows a fixed rubric; the
          skeptic can only lower it.
        </p>
        {exportHref ? (
          <a href={exportHref} className={buttonClass("secondary")}>
            Export CSV
          </a>
        ) : null}
      </div>
      {proven.length === 0 ? (
        <p className="rounded-md bg-accent-soft p-3 text-sm text-accent">
          No problems were proven in this file.
        </p>
      ) : (
        <ul className="space-y-2">
          {proven.map((f) => (
            <FindingItem key={f.id} f={f} />
          ))}
        </ul>
      )}
      {rejected.length > 0 ? (
        <details className="rounded-md border border-line p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Rejected proposals ({rejected.length})
          </summary>
          <ul className="mt-3 space-y-2">
            {rejected.map((f) => (
              <FindingItem key={f.id} f={f} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
