import "server-only";
import { BudgetError } from "@/lib/errors";

/**
 * One run's spending against its reserved cap (spec §5.4). A call whose worst-case cost would take the run
 * past the cap is not made. Costs are tracked in micro-dollars so repeated additions stay exact.
 */
// With 20k-token limits one strong call can hold about $0.26, and two can run at once (both Ask keys, or
// parallel specialists, escalating together), so the caps fit two: $1.00 per audit, $0.60 per question
// (were $0.50 and $0.05). Caps are ceilings; real audits cost cents (spec §9 #33).
export const CAPS = { audit: 1, question: 0.6 } as const;

const MICRO = 1_000_000;
const toMicro = (usd: number) => Math.round(usd * MICRO);

export class RunBudget {
  private spentMicro = 0;
  private pendingMicro = 0;

  constructor(readonly capUsd: number) {}

  get spentUsd(): number {
    return this.spentMicro / MICRO;
  }

  /** Holds `worstCaseUsd` for an in-flight call; throws BudgetError when it would exceed the cap. */
  hold(worstCaseUsd: number): () => void {
    const amount = toMicro(worstCaseUsd);
    if (this.spentMicro + this.pendingMicro + amount > toMicro(this.capUsd)) {
      throw new BudgetError("This run reached its spending cap, so it stopped before the next AI call.");
    }
    this.pendingMicro += amount;
    let released = false;
    return () => {
      if (!released) this.pendingMicro -= amount;
      released = true;
    };
  }

  add(costUsd: number): void {
    this.spentMicro += toMicro(costUsd);
  }
}
