import "server-only";
import { jevCostUsd } from "../ai/prices";
import { Limiter } from "../ai/throttle";
import { addS1Spend, s1Open } from "../budget/budget";
import type { RunBudget } from "../budget/run-budget";
import type { Db } from "../db/client";
import type { FallbackTrigger } from "./types";

/**
 * One run's System 1 accounting (spec §5.10.6, AC-37): at most 8 Jev requests at once, at most 400,000 input
 * tokens to Jev, three Jev failures and the rest go to the typed judge, and the global System 1 stop. Each
 * request's cost (input tokens × the Jev price) is added to the run budget and to `budget.s1_spent`.
 */
export const JEV_MAX_CONCURRENT = 8;
export const JEV_TOKEN_CAP = 400_000;
export const JEV_MAX_FAILURES = 3;

/** The global System 1 stop: whether Jev may still be asked, and adding a request's cost. */
export interface S1Gate {
  open(): Promise<boolean>;
  /** Adds the cost and says whether System 1 is still under its stop. */
  add(usd: number): Promise<boolean>;
}

/** The stop in the `budget` row. Read once per run, then kept current by each addition's own answer. */
export function dbGate(database: Db): S1Gate {
  let known: Promise<boolean> | undefined;
  return {
    open: () => (known ??= s1Open(database)),
    add: async (usd) => {
      const open = await addS1Spend(database, usd);
      known = Promise.resolve(open);
      return open;
    },
  };
}

/** Estimated input tokens of a request body, held against the cap while the request is in flight. */
export const estimateTokens = (body: unknown) => Math.ceil(JSON.stringify(body).length / 3);

export class S1Run {
  readonly limiter = new Limiter(JEV_MAX_CONCURRENT);
  private sent = 0;
  private pending = 0;
  private failed = 0;
  private stopped = false;

  constructor(
    private readonly budget: RunBudget,
    private readonly gate: S1Gate,
  ) {}

  get tokensSent(): number {
    return this.sent;
  }

  get failures(): number {
    return this.failed;
  }

  /** Why Jev may not be asked now, or null. Holds `estimate` tokens against the cap when it may. */
  async admit(estimate: number): Promise<FallbackTrigger | null> {
    if (this.failed >= JEV_MAX_FAILURES) return "jev_failures";
    if (this.sent + this.pending + estimate > JEV_TOKEN_CAP) return "token_cap";
    if (this.stopped || !(await this.gate.open())) return "s1_stop";
    this.pending += estimate;
    return null;
  }

  /** Settles an admitted request: releases its estimate and charges the tokens Jev billed. Returns the cost. */
  async settle(estimate: number, inputTokens: number): Promise<number> {
    this.pending = Math.max(this.pending - estimate, 0);
    this.sent += inputTokens;
    const cost = jevCostUsd(inputTokens);
    if (inputTokens > 0) {
      this.budget.add(cost);
      if (!(await this.gate.add(cost))) this.stopped = true;
    }
    return cost;
  }

  fail(): void {
    this.failed += 1;
  }
}
