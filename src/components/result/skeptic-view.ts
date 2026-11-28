import type { Finding } from "@/engine/verify/findings";
import type { StepRow } from "./types";

/**
 * What the Skeptic did (spec §5.2, AC-30), counted from the findings and the run's calls: how many it lowered or
 * rejected, how many Haiku votes it took and whether Sonnet broke a tie. Pure: counts only.
 */
const LOWERED = /^skeptic lowered it: /;
const REJECTED = /^skeptic: /;

/** The Skeptic's own words for a finding it lowered, or undefined. */
export const loweredReason = (f: Pick<Finding, "reason" | "status">) =>
  f.status === "proven" && f.reason && LOWERED.test(f.reason) ? f.reason.replace(LOWERED, "") : undefined;

/** A rejection's reason without the stored "skeptic: " prefix; the panel already says who rejected it. */
export const rejectedReason = (f: Pick<Finding, "reason">) => (f.reason ?? "").replace(REJECTED, "");

/** "Skeptic (Claude): 3 Haiku votes and a Sonnet tie-break · lowered 2 · rejected 2", or undefined. */
export function skepticLine(findings: readonly Finding[], steps: readonly StepRow[]): string | undefined {
  const calls = steps.filter((s) => s.agent === "skeptic" && s.type === "run.step.finished" && s.ok);
  if (calls.length === 0) return undefined;
  const haiku = calls.filter((s) => s.tier !== "strong").length;
  const sonnet = calls.length - haiku;
  const lowered = findings.filter((f) => loweredReason(f) !== undefined).length;
  const rejected = findings.filter((f) => f.status === "rejected" && REJECTED.test(f.reason ?? "")).length;
  const votes = `${haiku} Haiku ${haiku === 1 ? "verdict" : "votes"}${sonnet > 0 ? " and a Sonnet tie-break" : ""}`;
  return `Skeptic (Claude) challenged code's findings: ${votes} · kept the rest · lowered ${lowered} · rejected ${rejected}.`;
}
