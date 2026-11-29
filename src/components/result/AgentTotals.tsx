import { Card } from "@/components/ui/Card";
import { Stat } from "@/components/ui/Stat";
import { callCounts, costByAgent } from "./step-groups";
import { usd, type StepRow } from "./types";

/**
 * The run's totals (spec §5.6): Claude calls, Jev requests with Jev's cost, tokens and the audit's cost, then the
 * cost per agent as compact bars (HTML, so the text stays at body size on any width). Figures are passed as text
 * so they never count up from zero in a page that is printed or captured without scrolling.
 */
const n = (v: number) => v.toLocaleString("en-US");

function CostBars({ calls }: { calls: StepRow[] }) {
  const rows = costByAgent(calls);
  const max = Math.max(...rows.map((r) => r.value), 0);
  if (rows.length === 0) return null;
  return (
    <Card title="Cost by agent">
      <ul aria-label="Cost by agent in US dollars" className="space-y-1 text-xs">
        {rows.map((r) => (
          <li
            key={r.label}
            className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_4.5rem] items-center gap-2"
          >
            <span className="truncate text-muted">{r.label}</span>
            <span className="h-2 rounded-sm bg-sunken">
              <span
                className="block h-2 min-w-px rounded-sm bg-model"
                style={{ width: `${max > 0 ? (r.value / max) * 100 : 0}%` }}
              />
            </span>
            <span className="tabular text-right font-mono">{usd(r.value)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function AgentTotals({ calls, costUsd }: { calls: StepRow[]; costUsd: number }) {
  const counts = callCounts(calls);
  const tokensIn = calls.reduce((t, s) => t + s.tokensIn, 0);
  const tokensOut = calls.reduce((t, s) => t + s.tokensOut, 0);
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Stat label="Claude calls" value={n(counts.claude)} />
        <Stat label="Jev requests" value={n(counts.jev)} hint={`Jev cost ${usd(counts.jevCostUsd)}`} />
        <Stat label="Input tokens" value={n(tokensIn)} />
        <Stat label="Output tokens" value={n(tokensOut)} />
        <Stat label="Cost of this audit" value={usd(costUsd)} hint="cap $1.00" />
      </div>
      <CostBars calls={calls} />
    </>
  );
}
