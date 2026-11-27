import "server-only";
import { BudgetError } from "@/lib/errors";

/**
 * One run's spending against its reserved cap (spec §5.4). A call whose worst-case cost would take the run
 * past the cap is not made. Costs are tracked in micro-dollars so repeated additions stay exact.
 */
export const CAPS = { audit: 0.5, question: 0.05 } as const;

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
