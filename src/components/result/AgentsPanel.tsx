import { Suspense, type ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { AgentTotals } from "./AgentTotals";
import { hasSystem1, WHO_LABEL, WHO_TONE } from "./badges";
import { BandLegend } from "./BandChip";
import { KeyBudget } from "./KeyBudget";
import { callSteps, groupSteps } from "./step-groups";
import { StepList } from "./StepList";
import { Tip } from "./Tip";
import type { StepRow } from "./types";

/**
 * The Agents panel (spec §5.6, AC-58): the agent graph from graph.ts (`graph`), every call with who did it
 * (System 1, Haiku, Sonnet or code), a friendly name, its band, model, tokens, cost and time, opening to the same
 * detail as the live view, and the run's totals. The System 1 badge and band legend appear only when such
 * steps exist.
 */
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
  const calls = callSteps(steps);
  return (
    <div className="space-y-4">
      <Legend steps={steps} />
      {graph}
      <Card title="Steps in this run" tip={<Tip id="steps" />}>
        {hasSystem1(calls) ? (
          <div className="mb-2">
            <BandLegend />
          </div>
        ) : null}
        {calls.length === 0 ? (
          <p className="text-sm text-muted">No model calls were needed.</p>
        ) : (
          <StepList items={groupSteps(calls)} />
        )}
      </Card>
      <AgentTotals calls={calls} costUsd={costUsd} />
      <Suspense fallback={null}>
        <KeyBudget />
      </Suspense>
    </div>
  );
}
