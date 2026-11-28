import { Link2, ListChecks, ShieldAlert, Sigma, Users, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { AuditResult } from "@/server/workflows/audit";
import { profileTotals } from "./flow-data";
import {
  planCounts,
  findingFamily,
  proven,
  severityGroupOf,
  severityGroups,
  share,
  topFindings,
  type SeverityGroupId,
} from "./summary-data";

/**
 * The compact summary row under the headline (spec §5.6): severity, top findings, the data, checks and
 * numbers traced. Fills and icons carry severity; all text stays in text tokens.
 */
export const SEVERITY_FILL: Record<SeverityGroupId, string> = {
  high: "bg-bad",
  medium: "bg-warn",
  low: "bg-muted",
  observation: "bg-muted/40",
};

const SEVERITY_INK: Record<SeverityGroupId, string> = {
  high: "text-bad",
  medium: "text-warn",
  low: "text-muted",
  observation: "text-muted",
};

const SHORT: Record<SeverityGroupId, string> = {
  high: "high",
  medium: "med",
  low: "low",
  observation: "obs",
};

const FAMILY_ICON: Record<ReturnType<typeof findingFamily>, LucideIcon> = {
  quality: ListChecks,
  integrity: Link2,
  statistics: Sigma,
  hr: Users,
  security: ShieldAlert,
};

function MiniCard({
  label,
  aside,
  children,
  className = "min-w-[11.5rem]",
}: {
  label: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`relative flex shrink-0 snap-start flex-col gap-1 rounded-md border border-line bg-surface px-3 py-2 sm:min-w-0 ${className}`}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="truncate text-xs text-muted">{label}</h3>
        {aside ? <span className="tabular shrink-0 text-[11px] text-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

const Figure = ({ children }: { children: ReactNode }) => (
  <span className="font-heading text-xl leading-none font-semibold">{children}</span>
);

function SeverityCard({ findings }: { findings: AuditResult["findings"] }) {
  const groups = severityGroups(findings);
  const total = groups.reduce((n, g) => n + g.count, 0);
  const high = groups.find((g) => g.id === "high")?.count ?? 0;
  const shown = groups.filter((g) => g.count > 0);
  return (
    <MiniCard label="High severity" aside={`of ${total} proven`}>
      <Figure>{high}</Figure>
      <div
        role="img"
        aria-label={`Proven findings by severity: ${groups.map((g) => `${g.count} ${g.label.toLowerCase()}`).join(", ")}`}
        className={`mt-auto flex h-2 gap-0.5 overflow-hidden rounded-full ${total === 0 ? "bg-sunken" : ""}`}
      >
        {shown.map((g) => (
          <span
            key={g.id}
            title={`${g.label}: ${g.count}`}
            className={`h-full basis-0 ${SEVERITY_FILL[g.id]}`}
            style={{ flexGrow: g.count }}
          />
        ))}
      </div>
      <ul className="tabular flex justify-between gap-2 text-[11px] whitespace-nowrap text-muted" aria-hidden>
        {groups.map((g) => (
          <li key={g.id} className="flex items-center gap-1">
            <span className={`size-1.5 rounded-full ${SEVERITY_FILL[g.id]}`} />
            {g.count} {SHORT[g.id]}
          </li>
        ))}
      </ul>
    </MiniCard>
  );
}

function TopFindingsCard({ findings }: { findings: AuditResult["findings"] }) {
  const top = topFindings(findings);
  return (
    <MiniCard
      label="Top findings"
      aside={`${top.length} of ${proven(findings).length}`}
      className="min-w-[16rem] sm:col-span-2 lg:col-span-1"
    >
      {top.length === 0 ? <p className="text-xs text-muted">No proven findings.</p> : null}
      <ol className="space-y-0.5">
        {top.map((f) => {
          const Icon = FAMILY_ICON[findingFamily(f)];
          return (
            <li key={f.id} className="flex items-center gap-2 text-xs leading-4">
              <Icon
                aria-hidden
                className={`size-3.5 shrink-0 ${SEVERITY_INK[severityGroupOf(f.severity)]}`}
              />
              <span className="min-w-0 flex-1 truncate" title={f.title}>
                <span className="sr-only">{f.severity}: </span>
                {f.title}
              </span>
              <span className="tabular shrink-0 text-[11px] text-muted">
                {f.hits.toLocaleString("en-US")} {f.hits === 1 ? "hit" : "hits"}
              </span>
            </li>
          );
        })}
      </ol>
    </MiniCard>
  );
}

function DataCard({ audit }: { audit: AuditResult }) {
  const t = profileTotals(audit);
  const built = audit.cube.status === "built";
  return (
    <MiniCard label="Data" aside={`${t.tables} ${t.tables === 1 ? "table" : "tables"}`}>
      <Figure>
        {t.rows.toLocaleString("en-US")} <span className="text-xs font-normal text-muted">rows</span>
      </Figure>
      <p className="tabular text-xs text-muted">{t.columns.toLocaleString("en-US")} columns</p>
      <p className="mt-auto flex items-center gap-1.5 text-xs">
        <span className={`size-1.5 rounded-full ${built ? "bg-accent" : "bg-bad"}`} aria-hidden />
        {built ? "Cube built and tied out" : "Cube not built"}
      </p>
    </MiniCard>
  );
}

function ChecksCard({ plan }: { plan: AuditResult["plan"] }) {
  const c = planCounts(plan);
  const calls = plan.calls;
  return (
    <MiniCard label="Checks run" aside={`${c.mandatory} required`}>
      <Figure>
        {c.run} <span className="text-xs font-normal text-muted">· {c.flagged} flagged</span>
      </Figure>
      <ul
        aria-label={`${c.run} checks, ${c.flagged} found something`}
        className="mt-auto flex flex-wrap gap-[2px]"
      >
        {calls.map((call) => (
          <li
            key={call.id}
            title={`${call.title}: ${call.hits.toLocaleString("en-US")} ${call.hits === 1 ? "hit" : "hits"}`}
            className={`size-[7px] rounded-[1.5px] ${call.hits > 0 ? "bg-warn" : "bg-line"}`}
          >
            <span className="sr-only">
              {call.title}: {call.hits}
            </span>
          </li>
        ))}
      </ul>
    </MiniCard>
  );
}

function TracedCard({ report }: { report: AuditResult["report"] }) {
  const complete = report.traced >= report.numbers;
  return (
    <MiniCard label="Numbers traced to code">
      <Figure>
        {report.traced}/{report.numbers}
      </Figure>
      <div
        role="meter"
        aria-label="Numbers traced to code"
        aria-valuemin={0}
        aria-valuemax={report.numbers}
        aria-valuenow={report.traced}
        className={`mt-auto h-1.5 overflow-hidden rounded-full ${complete ? "bg-accent-soft" : "bg-warn-soft"}`}
      >
        <div
          className={`h-full rounded-full ${complete ? "bg-accent" : "bg-warn"}`}
          style={{ width: `${share(report.traced, report.numbers)}%` }}
        />
      </div>
      <p className="text-[11px] text-muted">
        {complete ? "Every number came from tested code" : `${report.untraced.length} not traced`}
      </p>
    </MiniCard>
  );
}

export function SummaryCards({ audit }: { audit: AuditResult }) {
  return (
    <div
      aria-label="Summary"
      role="group"
      className="relative -mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-[1.25fr_1.6fr_1fr_1fr_1fr]"
    >
      <SeverityCard findings={audit.findings} />
      <TopFindingsCard findings={audit.findings} />
      <DataCard audit={audit} />
      <ChecksCard plan={audit.plan} />
      <TracedCard report={audit.report} />
    </div>
  );
}
