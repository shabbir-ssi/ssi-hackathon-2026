import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Table } from "@/components/ui/Table";
import { NODES } from "@/server/workflows/graph";
import { seconds, usd, type StepRow } from "./types";

/** Who did what: the agent graph (from graph.ts, so it can't drift) and the timeline of this run's calls. */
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
        <Table
          caption="Model calls"
          columns={[
            { key: "agent", label: "Agent" },
            { key: "model", label: "Model" },
            { key: "tokens", label: "Tokens", numeric: true },
            { key: "cost", label: "Cost", numeric: true },
            { key: "time", label: "Time", numeric: true },
            { key: "ok", label: "Result" },
          ]}
          rows={calls.map((s) => ({
            agent: s.agent.replaceAll("_", " "),
            model: s.model,
            tokens: (s.tokensIn + s.tokensOut).toLocaleString("en-US"),
            cost: usd(s.costUsd),
            time: seconds(s.ms),
            ok: s.ok ? "ok" : "schema retry",
          }))}
          empty="No model calls were needed."
        />
      </Card>
    </div>
  );
}
