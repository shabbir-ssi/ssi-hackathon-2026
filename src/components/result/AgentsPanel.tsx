import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { NODES } from "@/server/workflows/graph";
import { DetailRow } from "./DetailRow";
import { callDetail, modelName } from "./feed-detail";
import { seconds, usd, type StepRow } from "./types";

/**
 * Who did what: the agent graph (from graph.ts, so it can't drift) and the timeline of this run's calls.
 * Each call opens like an activity row: the agent's reply, or the error of a failed attempt, with its usage.
 */
function CallSummary({ step }: { step: StepRow }) {
  const retry = step.attempt !== undefined && step.attempt > 1 ? ` · attempt ${step.attempt}` : "";
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
      <span className="min-w-0 flex-1 basis-40 first-letter:uppercase">
        {step.agent.replaceAll("_", " ")}
        <span className="text-xs text-muted">
          {step.model ? ` · ${modelName(step.model)}` : ""}
          {retry}
        </span>
      </span>
      <span className="tabular font-mono text-xs text-muted">
        {(step.tokensIn + step.tokensOut).toLocaleString("en-US")} tok · {usd(step.costUsd)} ·{" "}
        {seconds(step.ms)}
      </span>
      <Badge tone={step.ok ? "model" : "warn"}>{step.ok ? "ok" : "failed attempt"}</Badge>
    </span>
  );
}

export function AgentsPanel({ steps, rationale }: { steps: StepRow[]; rationale: string | null }) {
  const calls = steps.filter((s) => s.model);
  return (
    <div className="space-y-4">
      <Card title="Audit pipeline">
        <ol className="space-y-1.5 text-sm">
          {NODES.filter((n) => n.flow === "audit").map((n, i) => (
            <li key={n.id} className="flex flex-wrap items-center gap-2">
              <span className="tabular w-5 text-right text-xs text-muted">{i + 1}</span>
              <span>{n.label}</span>
              <Badge tone={n.kind === "agent" ? "model" : "code"}>
                {n.kind === "agent" ? `agent · ${n.model}` : "code"}
              </Badge>
            </li>
          ))}
        </ol>
        {rationale ? <p className="mt-3 text-sm text-muted">Orchestrator: {rationale}</p> : null}
      </Card>
      <Card title="Calls in this run">
        {calls.length === 0 ? (
          <p className="text-sm text-muted">No model calls were needed.</p>
        ) : (
          <ol aria-label="Model calls" className="-mx-1 divide-y divide-line">
            {calls.map((step, i) => (
              <li key={i} className="py-0.5">
                <DetailRow summary={<CallSummary step={step} />} detail={callDetail(step)} />
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
