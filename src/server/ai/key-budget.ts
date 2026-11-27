import "server-only";
import { cacheLife } from "next/cache";
import { env } from "@/lib/env";
import { log } from "@/lib/log";

/**
 * The gateway key's real spend and budget, from LiteLLM's `GET /key/info` (free; no model call). This is the
 * true figure: it counts every call made with the key, including development runs. Cached for a minute.
 */
export interface KeyBudget {
  spent: number;
  max: number | null;
}

const gatewayRoot = (baseUrl: string) => baseUrl.replace(/\/v1\/?$/, "");

export async function keyBudget(): Promise<KeyBudget | null> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 300 });
  try {
    const { LITELLM_BASE_URL, LITELLM_API_KEY } = env("ai");
    const res = await fetch(`${gatewayRoot(LITELLM_BASE_URL)}/key/info`, {
      headers: { Authorization: `Bearer ${LITELLM_API_KEY}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const info = ((await res.json()) as { info?: { spend?: number; max_budget?: number | null } }).info;
    return typeof info?.spend === "number" ? { spent: info.spend, max: info.max_budget ?? null } : null;
  } catch (error) {
    log("warn", "key_budget.unavailable", { reason: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}
