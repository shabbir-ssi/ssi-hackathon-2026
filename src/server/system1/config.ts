import "server-only";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import type { FallbackTrigger } from "./types";

/**
 * Whether Jev may be asked at all (spec §5.10.6). `SYSTEM1_MODE=off` is the kill switch; a missing
 * `TYPESAFE_API_KEY` behaves the same and is logged once per process. Either way the typed judge answers
 * every typed question and nothing else changes.
 */
export interface S1Config {
  apiKey: string | null;
  model: string;
  /** Set when Jev is not asked at all. */
  disabled: Extract<FallbackTrigger, "kill_switch" | "missing_key"> | null;
}

let warnedMissingKey = false;

export function system1Config(source: Record<string, string | undefined> = process.env): S1Config {
  const { TYPESAFE_API_KEY, SYSTEM1_MODE, JEV_MODEL } = env("system1", source);
  const apiKey = TYPESAFE_API_KEY ?? null;
  if (SYSTEM1_MODE === "off") return { apiKey, model: JEV_MODEL, disabled: "kill_switch" };
  if (apiKey === null) {
    if (!warnedMissingKey)
      log("warn", "system1.key_missing", { mode: SYSTEM1_MODE, fallback: "typed_judge" });
    warnedMissingKey = true;
    return { apiKey, model: JEV_MODEL, disabled: "missing_key" };
  }
  return { apiKey, model: JEV_MODEL, disabled: null };
}
