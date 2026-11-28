import { AskPanel } from "@/components/ask/AskPanel";
import { Tabs, type Tab } from "@/components/ui/Tabs";
import { PACKS } from "@/packs";
import type { AuditResult } from "@/server/workflows/audit";
import { AgentsPanel } from "./AgentsPanel";
import { AuditFlow } from "./AuditFlow";
import { CubePanel } from "./CubePanel";
import { DomainChip } from "./DomainChip";
import { EvalsPanel } from "./EvalsPanel";
import { FailureMessage } from "./FailureMessage";
import { auditFlow, flowSummary } from "./flow-data";
import { FindingsPanel } from "./FindingsPanel";
import { GuardrailsPanel } from "./GuardrailsPanel";
import { LiveProgress } from "./LiveProgress";
import { MethodsPanel } from "./MethodsPanel";
import { RisksPanel } from "./RisksPanel";
import { ResultHeading } from "./ResultHeading";
import { SummaryCards } from "./SummaryCards";
import type { ResultData } from "./types";
import { UsagePanel } from "./UsagePanel";

/** The result screen: headline, summary cards, the audit flow and the nine panels (spec §5.6). */
type Run = Extract<ResultData["source"], { kind: "run" }> | null;

function buildTabs(data: ResultData, audit: AuditResult, run: Run): Tab[] {
  const cubeHref = (table: string) => {
    const id = data.cubes.find((c) => c.table === table)?.id;
    return id ? `/api/cubes/${id}/ossie` : null;
  };
  const target =
    data.source.kind === "run" ? { uploadId: data.source.uploadId } : { sampleId: data.source.sampleId };
  const suggestions = [...audit.report.questions, ...data.packQuestions].slice(0, 6);
  return [
    {
      id: "findings",
      label: "Findings",
      count: audit.findings.filter((f) => f.status === "proven").length,
      content: (
        <FindingsPanel findings={audit.findings} exportHref={run ? `/api/runs/${run.runId}/export` : null} />
      ),
    },
    { id: "cube", label: "Data cube", content: <CubePanel cube={audit.cube} ossieHref={cubeHref} /> },
    { id: "ask", label: "Ask", content: <AskPanel target={target} suggestions={suggestions} /> },
    {
      id: "agents",
      label: "Agents",
      content: <AgentsPanel steps={data.steps} rationale={audit.plan.rationale} />,
    },
    { id: "methods", label: "Formulas & methods", content: <MethodsPanel audit={audit} /> },
    { id: "guardrails", label: "Guardrails", content: <GuardrailsPanel audit={audit} /> },
    { id: "evals", label: "Evals & rubric", content: <EvalsPanel evals={data.evals} /> },
    { id: "usage", label: "AI usage", content: <UsagePanel data={data} /> },
    { id: "risks", label: "Risks & limits", content: <RisksPanel audit={audit} /> },
  ];
}

function NotFinished({ error, spentUsd }: { error?: string; spentUsd: number }) {
  return (
    <div role="alert" className="rounded-lg bg-bad-soft p-4 sm:p-5">
      <FailureMessage error={error} spentUsd={spentUsd} />
    </div>
  );
}

/**
 * While a run is queued or running, after it failed, and while it waits for the user's choice of domain: the
 * live view (it shows where a failure stopped, or the "Which kind of data is this?" chooser, §9 #38).
 */
function liveView(data: ResultData, run: Run) {
  const pending = data.status === "queued" || data.status === "running";
  const ended = data.status === "failed" || data.status === "needs_domain";
  if (!pending && !ended) return undefined;
  if (!run) return pending ? null : undefined;
  const failedError = data.status === "failed" ? (data.error ?? "the audit failed") : undefined;
  return (
    <LiveProgress
      runId={run.runId}
      uploadId={run.uploadId}
      startedAt={data.startedAt}
      packLabels={Object.fromEntries([...PACKS.values()].map((p) => [p.id, p.label]))}
      failedError={failedError}
      question={data.status === "needs_domain" ? data.domainQuestion : undefined}
    />
  );
}

export function ResultView({ data }: { data: ResultData }) {
  const run = data.source.kind === "run" ? data.source : null;
  const live = liveView(data, run);
  if (live !== undefined) return live;
  if (!data.audit) return <NotFinished error={data.error} spentUsd={data.costUsd} />;
  const audit = data.audit;
  const nodes = auditFlow(data.steps, audit);
  return (
    <div className="space-y-3">
      <ResultHeading
        chip={
          <DomainChip
            label={audit.domain.label}
            confidence={audit.domain.confidence}
            askUser={audit.domain.askUser}
            uploadId={run?.uploadId ?? null}
            packs={[...PACKS.values()].map((p) => ({ id: p.id, label: p.label }))}
          />
        }
        headline={audit.report.headline}
        summary={audit.report.summary}
      />
      <SummaryCards audit={audit} />
      <AuditFlow
        nodes={nodes}
        summary={flowSummary(nodes)}
        elapsedMs={data.elapsedMs}
        costUsd={data.costUsd}
        tokens={data.steps.reduce((n, s) => n + s.tokensIn + s.tokensOut, 0)}
      />
      <Tabs tabs={buildTabs(data, audit, run)} />
    </div>
  );
}
