import { keyBudget } from "@/server/ai/key-budget";
import { Tip } from "./Tip";
import { usd } from "./types";

/** "AI budget: $0.82 of $25.00 used · $24.18 left", straight from the gateway. Renders nothing if unavailable. */
export async function KeyBudget() {
  const budget = await keyBudget();
  if (!budget) return null;
  const left = budget.max === null ? null : Math.max(0, budget.max - budget.spent);
  const share = budget.max ? Math.min(1, budget.spent / budget.max) : 0;
  return (
    <div className="space-y-1.5">
      <p className="tabular text-sm text-muted">
        AI budget: {usd(budget.spent)} {budget.max === null ? "spent" : `of ${usd(budget.max)} used`}
        {left === null ? "" : ` · ${usd(left)} left`} <Tip id="aiBudget" />
      </p>
      {budget.max ? (
        <div
          className="h-1.5 rounded-full bg-sunken"
          role="meter"
          aria-label="AI budget used"
          aria-valuemin={0}
          aria-valuemax={budget.max}
          aria-valuenow={budget.spent}
        >
          <div className="h-1.5 rounded-full bg-accent" style={{ width: `${(share * 100).toFixed(1)}%` }} />
        </div>
      ) : null}
    </div>
  );
}
