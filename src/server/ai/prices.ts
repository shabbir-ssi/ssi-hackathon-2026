import "server-only";
import type { Tier } from "./models";

/**
 * USD per million tokens, by tier: the gateway's own rates, measured 2026-11-27 from its
 * `x-litellm-response-cost` header (Haiku 5.5 $0.10 / $0.50; Sonnet 5.5 $2.20 / $11). Each call's recorded
 * cost comes from that header; this table is the fallback and sizes the worst-case hold before a call.
 */
export const PRICES: Record<Tier, { input: number; output: number; cacheRead: number }> = {
  fast: { input: 0.1, output: 0.5, cacheRead: 0.01 },
  strong: { input: 2.2, output: 11, cacheRead: 0.22 },
};

/** The gateway's real cost for one call, from its response header, or null when it is not there. */
export function gatewayCost(headers: Record<string, string> | undefined): number | null {
  const raw = headers?.["x-litellm-response-cost"];
  const value = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 1e6) / 1e6 : null;
}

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

/** TypeSafe Jev (spec §5.10.6): USD per million input tokens; output tokens are free. */
export const JEV_INPUT_PRICE = 0.042;

/** Cost of one Jev request from its `usage.input_tokens`, rounded to a millionth of a dollar. */
export function jevCostUsd(inputTokens: number): number {
  return Math.round(Math.max(inputTokens, 0) * JEV_INPUT_PRICE * PER_TOKEN * 1e6) / 1e6;
}

/** Worst case for a call before it is made: every prompt token uncached and the full output allowance. */
export function worstCaseUsd(tier: Tier, promptChars: number, maxOutputTokens: number): number {
  return costUsd(tier, { inputTokens: Math.ceil(promptChars / 3), outputTokens: maxOutputTokens });
}
