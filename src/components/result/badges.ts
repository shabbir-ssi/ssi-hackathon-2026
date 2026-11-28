import type { Tone } from "@/components/ui/Badge";
import { NODES } from "@/server/workflows/graph";

/**
 * Who did a step (spec §5.6, AC-58): System 1 (TypeSafe's Jev, or Claude answering its typed question instead),
 * Claude Haiku, Claude Sonnet, or tested code. One colour each: amber for System 1, ink blue for Claude, deep
 * green for code. Pure, so the live view and the Agents panel label steps the same way.
 */
export type Who = "system1" | "haiku" | "sonnet" | "code";

export const WHO_LABEL: Record<Who, string> = {
  system1: "System 1",
  haiku: "Haiku",
  sonnet: "Sonnet",
  code: "code",
};

export const WHO_TONE: Record<Who, Tone> = { system1: "warn", haiku: "model", sonnet: "model", code: "code" };

export interface StepLike {
  agent: string;
  model?: string | null;
  tier?: "fast" | "strong" | null;
}

export const isSystem1 = (agent: string) => agent === "system1" || agent.startsWith("system1:");

function claudeTier(step: StepLike): Who {
  if (step.tier === "strong") return "sonnet";
  if (step.tier === "fast") return "haiku";
  return /sonnet/i.test(step.model ?? "") ? "sonnet" : "haiku";
}

export function whoDid(step: StepLike): Who {
  if (isSystem1(step.agent)) return "system1";
  return step.model ? claudeTier(step) : "code";
}

/** True for a call that ran on Sonnet for a role whose graph node is on Haiku: an escalation, shown as such. */
export function escalated(step: StepLike): boolean {
  const node = NODES.find((n) => n.id === step.agent);
  return Boolean(step.model) && node?.model === "fast" && whoDid(step) === "sonnet";
}

export interface EventLike {
  type: string;
  emittedBy: string;
  data: Record<string, unknown>;
  usage?: { model: string } | null;
}

const tierOf = (v: unknown) => (v === "fast" || v === "strong" ? v : null);

/** The step behind a live event: a model call by its tier, a System 1 event as System 1, the rest as code. */
export function stepOfEvent(e: EventLike): StepLike | null {
  if (e.type !== "run.step.finished") return null;
  return { agent: e.emittedBy, model: e.usage?.model ?? "model", tier: tierOf(e.data.tier) };
}

export function whoOfEvent(e: EventLike): Who {
  if (e.type.startsWith("system1.") || isSystem1(e.emittedBy)) return "system1";
  const step = stepOfEvent(e);
  return step ? whoDid(step) : "code";
}

/** True when the run has any System 1 step: only then is the System 1 badge shown at all. */
export const hasSystem1 = (steps: readonly StepLike[]) => steps.some((s) => isSystem1(s.agent));

/** "act", "review" or "hand_off" as words for a band chip. */
export const BAND_LABEL: Record<string, string> = { act: "act", review: "review", hand_off: "hand off" };

/** The band and who answered, read defensively from a System 1 step's event data. */
export function system1Facts(data: Record<string, unknown>): { band?: string; byClaude: boolean } {
  const list = Array.isArray(data.judgements) ? (data.judgements as Record<string, unknown>[]) : [];
  const first = list[0] ?? data;
  const band = typeof first.band === "string" ? first.band : undefined;
  return { ...(band ? { band } : {}), byClaude: first.source === "claude" };
}
