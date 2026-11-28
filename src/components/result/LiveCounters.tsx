import type { Counters } from "./live-state";
import { Tip } from "./Tip";
import type { TipId } from "./tooltips";
import { usd } from "./types";

/** Running totals, counted from the events: what the agents have used, and how the review is going. */
type Figure = [label: string, value: string];

const n = (v: number) => v.toLocaleString("en-US");

function Group({ title, tip, figures }: { title: string; tip: TipId; figures: Figure[] }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1">
        <h3 className="text-xs font-medium text-fg">{title}</h3>
        <Tip id={tip} />
      </div>
      <dl className={`mt-2 grid gap-x-3 gap-y-3 ${figures.length > 3 ? "grid-cols-4" : "grid-cols-3"}`}>
        {figures.map(([label, value]) => (
          <div key={label} className="min-w-0 border-l border-line pl-2.5">
            <dt className="truncate text-[11px] text-muted">{label}</dt>
            <dd className="tabular mt-0.5 font-mono text-lg leading-tight font-medium tracking-tight text-fg">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function LiveCounters({ counters: c }: { counters: Counters }) {
  return (
    <div className="space-y-4">
      <Group
        title="AI usage so far"
        tip="liveUsage"
        figures={[
          ["Model calls", n(c.calls)],
          ["Tokens", n(c.tokens)],
          ["AI cost", usd(c.costUsd)],
        ]}
      />
      <Group
        title="Review so far"
        tip="liveReview"
        figures={[
          ["Checks run", c.checks === null ? "—" : n(c.checks)],
          ["Proposed", n(c.proposed)],
          ["Verified", n(c.verified)],
          ["Rejected", n(c.rejected)],
        ]}
      />
    </div>
  );
}
