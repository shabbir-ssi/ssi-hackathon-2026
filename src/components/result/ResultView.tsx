import { AskPanel } from "@/components/ask/AskPanel";
import { Tabs, type Tab } from "@/components/ui/Tabs";
import { PACKS } from "@/packs";
import type { AuditResult } from "@/server/workflows/audit";
import { AgentsPanel } from "./AgentsPanel";
import { CubePanel } from "./CubePanel";
import { DomainChip } from "./DomainChip";
import { EvalsPanel } from "./EvalsPanel";
import { FindingsPanel } from "./FindingsPanel";
import { GuardrailsPanel } from "./GuardrailsPanel";
import { LiveProgress } from "./LiveProgress";
import { MethodsPanel } from "./MethodsPanel";
import { RisksPanel } from "./RisksPanel";
import { SummaryStrip } from "./SummaryStrip";
import type { ResultData } from "./types";
import { UsagePanel } from "./UsagePanel";

/** The result screen: header, summary strip and the nine panels (spec §5.6). */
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

function NotFinished({ error }: { error?: string }) {
  return (
    <p className="rounded-md bg-bad-soft p-4 text-bad">
      This audit didn’t finish: {error ?? "unknown error"}. Unused budget was released.
    </p>
  );
}

export function ResultView({ data }: { data: ResultData }) {
  const run = data.source.kind === "run" ? data.source : null;
  if (data.status === "queued" || data.status === "running")
    return run ? <LiveProgress runId={run.runId} /> : null;
  if (!data.audit) return <NotFinished error={data.error} />;
  const audit = data.audit;
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <DomainChip
          label={audit.domain.label}
          confidence={audit.domain.confidence}
          askUser={audit.domain.askUser}
          uploadId={run?.uploadId ?? null}
          packs={[...PACKS.values()].map((p) => ({ id: p.id, label: p.label }))}
        />
        <h2 className="font-heading text-xl font-semibold sm:text-2xl">{audit.report.headline}</h2>
        <p className="max-w-3xl text-muted">{audit.report.summary}</p>
      </div>
      <SummaryStrip data={data} />
      <Tabs tabs={buildTabs(data, audit, run)} />
    </div>
  );
}
