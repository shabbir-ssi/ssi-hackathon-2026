import { AskPanel } from "@/components/ask/AskPanel";
import { Tabs, type Tab } from "@/components/ui/Tabs";
import { PACKS, type PackId } from "@/packs";
import type { AuditResult } from "@/server/workflows/audit";
import { AgentsPanel } from "./AgentsPanel";
import { AnalysisPanel } from "./AnalysisPanel";
import { AuditFlow } from "./AuditFlow";
import { DomainChip } from "./DomainChip";
import { FailureMessage } from "./FailureMessage";
import { auditFlow, flowSummary } from "./flow-data";
import { FindingsPanel } from "./FindingsPanel";
import { FreshAuditButton } from "./FreshAuditButton";
import { LiveProgress } from "./LiveProgress";
import { ResultHeading } from "./ResultHeading";
import { SummaryCards } from "./SummaryCards";
import { Tip } from "./Tip";
import { TAB_TIPS } from "./tooltips";
import { TrustPanel } from "./TrustPanel";
import type { ResultData } from "./types";
import { reportNote } from "./summary-data";
import { claimCheckLine, firstPick, withSubjects } from "./system1-view";

/**
 * The result screen (spec §5.6, AC-57): headline, the domain chip, the written summary, the summary strip and
 * exactly five panels: Audit, Data Analysis, Ask, Agents and Trust.
 */
type Run = Extract<ResultData["source"], { kind: "run" }> | null;

export const PANELS = ["Audit", "Data Analysis", "Ask", "Agents", "Trust"] as const;

function agentGraph(data: ResultData, audit: AuditResult) {
  const nodes = auditFlow(data.steps, audit);
  return (
    <AuditFlow
      nodes={nodes}
      summary={flowSummary(nodes)}
      elapsedMs={data.elapsedMs}
      costUsd={data.costUsd}
      tokens={data.steps.reduce((n, s) => n + s.tokensIn + s.tokensOut, 0)}
    />
  );
}

function buildTabs(data: ResultData, audit: AuditResult, run: Run): Tab[] {
  const target =
    data.source.kind === "run" ? { uploadId: data.source.uploadId } : { sampleId: data.source.sampleId };
  // Only the AI analyst's three questions (owner, 2026-11-29); results stored before then kept the Reporter's.
  const suggestions = (audit.questions ?? audit.report.questions ?? []).slice(0, 3);
  const exportHref = run ? `/api/runs/${run.runId}/export` : null;
  const steps = withSubjects(data.steps, audit.system1 ?? []);
  return [
    {
      id: "audit",
      label: "Audit",
      count: audit.findings.filter((f) => f.status === "proven").length,
      content: <FindingsPanel audit={audit} steps={steps} exportHref={exportHref} />,
    },
    { id: "analysis", label: "Data Analysis", content: <AnalysisPanel audit={audit} /> },
    {
      id: "ask",
      label: "Ask",
      content: <AskPanel target={target} suggestions={suggestions} />,
    },
    {
      id: "agents",
      label: "Agents",
      content: <AgentsPanel steps={steps} costUsd={data.costUsd} graph={agentGraph(data, audit)} />,
    },
    { id: "trust", label: "Trust", content: <TrustPanel audit={audit} evals={data.evals} /> },
  ];
}

/** Each tab's tooltip, looked up by the tab's stable id. */
function withTips(tabs: Tab[]): Tab[] {
  return tabs.map((t) => {
    const tip = TAB_TIPS[t.id];
    return tip ? { ...t, tip: <Tip id={tip} /> } : t;
  });
}

function NotFinished({ error, spentUsd }: { error?: string; spentUsd: number }) {
  return (
    <div role="alert" className="rounded-lg bg-bad-soft p-4 sm:p-5">
      <FailureMessage error={error} spentUsd={spentUsd} />
    </div>
  );
}

/** While a run is queued or running, and after it failed: the live view (it shows where a failure stopped). */
function liveView(data: ResultData, run: Run) {
  const pending = data.status === "queued" || data.status === "running";
  const ended = data.status === "failed";
  if (!pending && !ended) return undefined;
  if (!run) return pending ? null : undefined;
  const failedError = data.status === "failed" ? (data.error ?? "the audit failed") : undefined;
  return (
    <div className="space-y-3">
      <LiveProgress
        runId={run.runId}
        startedAt={data.startedAt}
        packLabels={Object.fromEntries([...PACKS.values()].map((p) => [p.id, p.label]))}
        failedError={failedError}
      />
      {ended ? <FreshRow uploadId={run.uploadId} /> : null}
    </div>
  );
}

/** "Run a fresh audit" for an uploaded file (never on the pre-run samples), right-aligned. */
function FreshRow({ uploadId }: { uploadId: string }) {
  return (
    <div className="flex justify-end">
      <FreshAuditButton uploadId={uploadId} />
    </div>
  );
}

function firstPickProp(audit: AuditResult) {
  const pick = firstPick(audit.system1 ?? []);
  if (!pick) return {};
  const label =
    PACKS.get(pick.pack as PackId)?.label ?? PACKS.get(pick.pack.replaceAll("_", "-") as PackId)?.label;
  return { firstPick: { label: label ?? pick.pack, band: pick.band, byClaude: pick.source === "claude" } };
}

function claimProps(audit: AuditResult) {
  const line = claimCheckLine(audit.system1 ?? [], audit.report.flagged?.length ?? 0);
  return line ? { claimCheck: line } : {};
}

function usageOf(data: ResultData) {
  const calls = data.steps.filter((s) => s.model);
  return {
    elapsedMs: data.elapsedMs,
    costUsd: data.costUsd,
    tokens: calls.reduce((n, s) => n + s.tokensIn + s.tokensOut, 0),
  };
}

export function ResultView({ data }: { data: ResultData }) {
  const run = data.source.kind === "run" ? data.source : null;
  const live = liveView(data, run);
  if (live !== undefined) return live;
  if (!data.audit) return <NotFinished error={data.error} spentUsd={data.costUsd} />;
  const audit = data.audit;
  return (
    <div className="space-y-3">
      {run ? <FreshRow uploadId={run.uploadId} /> : null}
      <ResultHeading
        chip={
          <DomainChip
            label={audit.domain.label}
            verdict={audit.domainVerdict}
            roles={audit.roles}
            firstPickLabel={PACKS.get(audit.domain.suggested)?.label}
            {...firstPickProp(audit)}
          />
        }
        headline={audit.report.headline}
        summary={audit.report.summary}
        note={reportNote(audit.report)}
        {...(audit.report.cleanBill ? { cleanBill: audit.report.cleanBill } : {})}
        {...claimProps(audit)}
        flagged={audit.report.flagged}
      />
      <SummaryCards audit={audit} usage={usageOf(data)} />
      <Tabs tabs={withTips(buildTabs(data, audit, run))} />
    </div>
  );
}
