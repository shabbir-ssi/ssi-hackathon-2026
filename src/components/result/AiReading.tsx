import { Badge, type Tone } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import type { Finding } from "@/engine/verify/findings";
import type { Note } from "@/engine/verify/notes";
import type { AuditResult } from "@/server/workflows/audit";
import { MARK_LABEL } from "./summary-data";
import { Tip } from "./Tip";

/**
 * The AI's reading, first on the Findings panel (spec §5.6, AC-57): the domain with its reasons, then every
 * finding and note in the AI's words, each with the mark code gave it. Nothing the AI said is hidden.
 */
const MARK_TONE: Record<NonNullable<Finding["mark"]>, Tone> = {
  verified: "code",
  not_checkable: "neutral",
  no_support: "neutral",
  withheld: "warn",
};

function Mark({ mark }: { mark: Finding["mark"] }) {
  if (!mark) return null;
  return (
    <Badge tone={MARK_TONE[mark]}>
      {mark === "verified" ? "✓ " : mark === "withheld" ? "AI · " : ""}
      {MARK_LABEL[mark]}
    </Badge>
  );
}

function AiFindingItem({ f }: { f: Finding }) {
  return (
    <li className="rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Mark mark={f.mark} />
        {f.mark === "verified" ? <span className="text-xs text-muted">from AI</span> : null}
      </div>
      <p className="mt-1.5">{f.claim}</p>
      {f.mark === "not_checkable" && f.reason ? <p className="mt-1 text-xs text-muted">{f.reason}</p> : null}
      {f.checkedBy ? (
        <p className="mt-1 text-xs text-muted">
          Code ran <span className="font-mono">{f.checkedBy.tool}</span>
          {f.hits > 0 ? `: ${f.hits.toLocaleString("en-US")} ${f.hits === 1 ? "row" : "rows"}` : ": no rows"}
        </p>
      ) : null}
    </li>
  );
}

/** The columns the AI named for the pack's roles; "used" when the pack's checks and metrics ran on them. */
function PackRoles({ readings }: { readings?: AuditResult["packRoles"] }) {
  if (!readings || readings.length === 0) return null;
  return (
    <ul aria-label="Pack roles" className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
      {readings.map((r) => (
        <li key={`${r.role}-${r.column}`} className="rounded bg-sunken px-2 py-0.5 text-muted">
          {r.label}: <span className="font-mono">{r.column}</span>
          {r.used ? " · used" : " · not used: the column is missing or of another type"}
        </li>
      ))}
    </ul>
  );
}

function NoteItem({ note }: { note: Note }) {
  return (
    <li className="rounded-md border border-line p-3">
      <Mark mark={note.mark ?? "not_checkable"} />
      <p className="mt-1.5">{note.text}</p>
      {note.about ? <p className="mt-1 text-xs text-muted">About {note.about}</p> : null}
    </li>
  );
}

export function AiReading({ audit, findings }: { audit: AuditResult; findings: Finding[] }) {
  const verdict = audit.domainVerdict;
  const notes = audit.notes ?? [];
  return (
    <Card title="The AI's reading" tip={<Tip id="aiReading" />}>
      <div className="space-y-3 text-sm">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Domain: {audit.domain.label}</span>
            <Badge tone="neutral">{MARK_LABEL.not_checkable}</Badge>
          </div>
          {verdict && verdict.reasons.length > 0 ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
              {verdict.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          ) : null}
          <PackRoles readings={audit.packRoles} />
        </div>
        {findings.length > 0 ? (
          <ul aria-label="AI findings" className="space-y-2">
            {findings.map((f) => (
              <AiFindingItem key={f.id} f={f} />
            ))}
          </ul>
        ) : null}
        {notes.length > 0 ? (
          <ul aria-label="AI notes" className="space-y-2">
            {notes.map((n, i) => (
              <NoteItem key={i} note={n} />
            ))}
          </ul>
        ) : null}
        {findings.length === 0 && notes.length === 0 ? (
          <p className="text-muted">The AI analyst stated no findings or notes for this file.</p>
        ) : null}
      </div>
    </Card>
  );
}
