import "server-only";
import { QuotaError } from "@/lib/errors";

/**
 * Gateway politeness (spec §5.7, AC-32): at most 4 model calls at once per run, and a 429 waits for its
 * Retry-After (or a short backoff) before trying again, up to 3 times, then fails the run with a message.
 */
export const MAX_CONCURRENT = 4;
export const MAX_RETRIES = 3;

export class Limiter {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly max = MAX_CONCURRENT) {}

  get running(): number {
    return this.active;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }
}

interface HttpLikeError {
  statusCode?: number;
  responseHeaders?: Record<string, string | undefined>;
}

const asHttp = (error: unknown): HttpLikeError =>
  typeof error === "object" && error !== null ? (error as HttpLikeError) : {};

/** Seconds to wait from a 429's Retry-After header, or exponential backoff (1, 2, 4 s) when absent. */
export function retryDelayMs(error: unknown, attempt: number): number | null {
  const http = asHttp(error);
  if (http.statusCode !== 429) return null;
  const header = Number(http.responseHeaders?.["retry-after"]);
  return Number.isFinite(header) && header >= 0 ? Math.min(header, 60) * 1000 : 1000 * 2 ** attempt;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `task`, retrying only on 429 rate limits. Other errors pass straight through. */
export async function withRateLimitRetry<T>(
  task: () => Promise<T>,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      const delay = retryDelayMs(error, attempt);
      if (delay === null) throw error;
      if (attempt >= MAX_RETRIES)
        throw new QuotaError("The AI gateway is busy right now. Please try again in a minute.");
      await wait(delay);
    }
  }
}
