import { Suspense, type ReactNode } from "react";
import { BarChart } from "@/components/charts/BarChart";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Stat } from "@/components/ui/Stat";
import { BAND_LABEL, escalated, hasSystem1, WHO_LABEL, WHO_TONE, whoDid } from "./badges";
import { DetailRow } from "./DetailRow";
import { callDetail, modelName } from "./feed-detail";
import { KeyBudget } from "./KeyBudget";
import { Tip } from "./Tip";
import { seconds, usd, type StepRow } from "./types";

/**
 * The Agents panel (spec §5.6, AC-58): the agent graph from graph.ts (`graph`), every step with who did it
 * (System 1, Haiku, Sonnet or code), its band, model, tokens, cost and time, opening to the same detail as the
 * live view, and the run's totals for cost and tokens. The System 1 badge appears only when such steps exist.
 */
export function WhoBadge({ step }: { step: StepRow }) {
  const who = whoDid(step);
  return <Badge tone={WHO_TONE[who]}>{WHO_LABEL[who]}</Badge>;
}

function System1Chips({ step }: { step: StepRow }) {
  if (whoDid(step) !== "system1") return null;
  return (
    <>
      {step.band ? <Badge tone="warn">{BAND_LABEL[step.band] ?? step.band}</Badge> : null}
      {step.byClaude ? <span className="text-xs text-muted">answered by Claude</span> : null}
    </>
  );
}

function CallSummary({ step }: { step: StepRow }) {
  const retry = step.attempt !== undefined && step.attempt > 1 ? ` · attempt ${step.attempt}` : "";
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
      <span className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-1.5">
        <WhoBadge step={step} />
        <span className="first-letter:uppercase">{step.agent.replaceAll("_", " ")}</span>
        <span className="text-xs text-muted">
          {step.model ? modelName(step.model) : ""}
          {retry}
          {escalated(step) ? " · escalated to Sonnet" : ""}
        </span>
        <System1Chips step={step} />
      </span>
      <span className="tabular font-mono text-xs text-muted">
        {(step.tokensIn + step.tokensOut).toLocaleString("en-US")} tok · {usd(step.costUsd)} ·{" "}
        {seconds(step.ms)}
      </span>
      {step.ok ? null : <Badge tone="warn">failed attempt</Badge>}
    </span>
  );
}

function Totals({ calls, costUsd }: { calls: StepRow[]; costUsd: number }) {
  const tokensIn = calls.reduce((n, s) => n + s.tokensIn, 0);
  const tokensOut = calls.reduce((n, s) => n + s.tokensOut, 0);
  const byAgent = new Map<string, number>();
  for (const s of calls) byAgent.set(s.agent, (byAgent.get(s.agent) ?? 0) + s.costUsd);
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Calls" value={calls.length} tip={<Tip id="calls" />} />
        <Stat label="Input tokens" value={tokensIn.toLocaleString("en-US")} tip={<Tip id="inputTokens" />} />
        <Stat
          label="Output tokens"
          value={tokensOut.toLocaleString("en-US")}
          tip={<Tip id="outputTokens" />}
        />
        <Stat label="Cost of this audit" value={usd(costUsd)} hint="cap $1.00" tip={<Tip id="auditCost" />} />
      </div>
      {byAgent.size > 0 ? (
        <Card title="Cost by agent" tip={<Tip id="costByAgent" />}>
          <BarChart
            label="Cost by agent in US dollars"
            data={[...byAgent].map(([label, value]) => ({ label: label.replaceAll("_", " "), value }))}
          />
        </Card>
      ) : null}
    </>
  );
}

function Legend({ steps }: { steps: StepRow[] }) {
  const kinds = hasSystem1(steps)
    ? (["system1", "haiku", "sonnet", "code"] as const)
    : (["haiku", "sonnet", "code"] as const);
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      Who did each step:
      {kinds.map((k) => (
        <Badge key={k} tone={WHO_TONE[k]}>
          {WHO_LABEL[k]}
        </Badge>
      ))}
    </p>
  );
}

export function AgentsPanel({
  steps,
  costUsd,
  graph,
}: {
  steps: StepRow[];
  costUsd: number;
  graph: ReactNode;
}) {
  const calls = steps.filter((s) => s.model || whoDid(s) === "system1");
  return (
    <div className="space-y-4">
      <Legend steps={steps} />
      {graph}
      <Card title="Steps in this run" tip={<Tip id="steps" />}>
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
      <Totals calls={calls} costUsd={costUsd} />
      <Suspense fallback={null}>
        <KeyBudget />
      </Suspense>
    </div>
  );
}
