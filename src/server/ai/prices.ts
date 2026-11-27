import "server-only";
import type { Tier } from "./models";

/**
 * USD per million tokens, by tier. These are Anthropic list prices for the model classes behind the
 * gateway; replace them with the gateway's own prices once confirmed (spec §9 #2). Every cost shown in the
 * app and every budget decision is computed from this table.
 */
export const PRICES: Record<Tier, { input: number; output: number; cacheRead: number }> = {
  fast: { input: 1, output: 5, cacheRead: 0.1 },
  strong: { input: 3, output: 15, cacheRead: 0.3 },
};

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}

const PER_TOKEN = 1 / 1_000_000;

/** Cost of one call, rounded to a millionth of a dollar (the precision of the `numeric(12,6)` columns). */
export function costUsd(tier: Tier, usage: Usage): number {
  const price = PRICES[tier];
  const cached = Math.min(usage.cachedInputTokens ?? 0, usage.inputTokens);
  const raw =
    (usage.inputTokens - cached) * price.input * PER_TOKEN +
    cached * price.cacheRead * PER_TOKEN +
    usage.outputTokens * price.output * PER_TOKEN;
  return Math.round(raw * 1e6) / 1e6;
}

/** Worst case for a call before it is made: every prompt token uncached and the full output allowance. */
export function worstCaseUsd(tier: Tier, promptChars: number, maxOutputTokens: number): number {
  return costUsd(tier, { inputTokens: Math.ceil(promptChars / 3), outputTokens: maxOutputTokens });
}
