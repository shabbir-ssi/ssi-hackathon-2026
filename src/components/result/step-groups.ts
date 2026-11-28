import { isSystem1 } from "./badges";
import { jobOf, stepName } from "./step-names";
import type { StepRow } from "./types";

/**
 * The Agents panel's list (spec §5.6, AC-58), built from a run's step rows. Only real calls are listed: Claude
 * calls and System 1 requests. A fallback row (Claude answered instead of Jev) is folded into its request as the
 * reason; the first-pick summary event repeats the domain request and is left out. Runs of System 1 requests of
 * one kind fold into one line that opens to the requests. Pure: every figure is copied or summed.
 */
export type StepItem =
  { kind: "step"; step: StepRow } | { kind: "group"; job: string; agent: string; steps: StepRow[] };

const isCall = (s: StepRow) =>
  (s.type === "run.step.finished" && Boolean(s.model)) || (s.type === "system1.judged" && isSystem1(s.agent));

const key = (s: StepRow) => `${s.agent}|${s.subject ?? ""}`;

/** The calls of a run, with each fallback's trigger moved onto the request it belongs to. */
export function callSteps(steps: readonly StepRow[]): StepRow[] {
  const triggers = new Map<string, string>();
  for (const s of steps) if (s.type === "system1.fallback" && s.trigger) triggers.set(key(s), s.trigger);
  return steps.filter(isCall).map((s) => {
    const trigger = s.type === "system1.judged" ? triggers.get(key(s)) : undefined;
    if (!trigger) return s;
    triggers.delete(key(s));
    return { ...s, trigger };
  });
}

/** Consecutive System 1 requests of the same kind become one group (a lone request stays a line). */
export function groupSteps(calls: readonly StepRow[]): StepItem[] {
  const items: StepItem[] = [];
  for (const step of calls) {
    const job = jobOf(step.agent);
    const last = items.at(-1);
    if (job && last?.kind === "group" && last.job === job) last.steps.push(step);
    else if (job && last?.kind === "step" && jobOf(last.step.agent) === job)
      items[items.length - 1] = { kind: "group", job, agent: step.agent, steps: [last.step, step] };
    else items.push({ kind: "step", step });
  }
  return items;
}

export interface Usage {
  tokens: number;
  costUsd: number;
  ms: number;
}

export const usageOf = (steps: readonly StepRow[]): Usage => ({
  tokens: steps.reduce((n, s) => n + s.tokensIn + s.tokensOut, 0),
  costUsd: steps.reduce((n, s) => n + s.costUsd, 0),
  ms: steps.reduce((n, s) => n + s.ms, 0),
});

/** How many requests ended in each band, e.g. { act: 10, review: 1 }. */
export function bandCounts(steps: readonly StepRow[]): [band: string, count: number][] {
  const counts = new Map<string, number>();
  for (const s of steps) if (s.band) counts.set(s.band, (counts.get(s.band) ?? 0) + 1);
  return ["act", "review", "hand_off"].flatMap((b) => (counts.has(b) ? [[b, counts.get(b) ?? 0]] : []));
}

const JEV = "Jev (System 1)";

/** Cost per agent, System 1 requests summed as one "Jev" line, most expensive first. */
export function costByAgent(calls: readonly StepRow[]): { label: string; value: number }[] {
  const byAgent = new Map<string, number>();
  for (const s of calls) {
    const label = isSystem1(s.agent) ? JEV : stepName(s.agent);
    byAgent.set(label, (byAgent.get(label) ?? 0) + s.costUsd);
  }
  return [...byAgent].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

/** The run's split: Claude calls and Jev requests (a request Jev was not asked has no model). */
export function callCounts(calls: readonly StepRow[]) {
  const jev = calls.filter((s) => isSystem1(s.agent) && s.model);
  return {
    claude: calls.filter((s) => !isSystem1(s.agent)).length,
    jev: jev.length,
    jevCostUsd: jev.reduce((n, s) => n + s.costUsd, 0),
  };
}
