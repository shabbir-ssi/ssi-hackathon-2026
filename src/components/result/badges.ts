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

/**
 * What each band means (spec §5.10.5), for the legend and the chip's tooltip. Review on a reading that takes no
 * further call (what a column measures, whether a check applies, the injection screen) keeps code's safe default.
 */
export const BAND_HELP: Record<string, string> = {
  act: "Jev was sure, and its answer was used",
  review:
    "Jev was unsure, so Claude answered the same question (for a column's kind, a check's applicability or the injection screen, code's safe default is kept)",
  hand_off: "neither was sure, so the AI analyst or the question guard decided",
};

const RANK: Record<string, number> = { act: 0, review: 1, hand_off: 2 };

/** The least certain band of a step's judgements: one unsure reading makes the step unsure. */
export function worstBand(bands: readonly string[]): string | undefined {
  return bands.reduce<string | undefined>(
    (worst, b) => (worst === undefined || (RANK[b] ?? 0) > (RANK[worst] ?? 0) ? b : worst),
    undefined,
  );
}

export interface System1Facts {
  band?: string;
  byClaude: boolean;
  /** The request's subject: a column id, a finding or sentence id, or "question". */
  subject?: string;
  /** On a fallback row: why Claude answered instead of Jev. */
  trigger?: string;
}

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/**
 * A step's band from its judgements: hand off when any reading was handed off; review when any was unsure or
 * Claude answered in Jev's place (Jev was unsure); act only when Jev was sure of every reading.
 */
export function stepBand(bands: readonly string[], byClaude: boolean): string | undefined {
  const worst = worstBand(bands);
  return worst === "act" && byClaude ? "review" : worst;
}

/** The band, who answered, the subject and any fallback trigger, read defensively from a System 1 step's data. */
export function system1Facts(data: Record<string, unknown>): System1Facts {
  const list = Array.isArray(data.judgements) ? (data.judgements as Record<string, unknown>[]) : [data];
  const byClaude = list.some((j) => j.source === "claude");
  const band = stepBand(
    list.map((j) => j.band).filter((b): b is string => typeof b === "string"),
    byClaude,
  );
  const subject = text(data.subject);
  const trigger = text(data.trigger);
  return {
    ...(band ? { band } : {}),
    byClaude,
    ...(subject ? { subject } : {}),
    ...(trigger ? { trigger } : {}),
  };
}
