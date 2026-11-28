import type { GraphNode } from "@/server/workflows/graph";

/**
 * How each kind of graph node looks (spec §5.6): ink blue and round for a Claude agent, deep green and square
 * for tested code, amber for System 1's typed questions. One map, so the live tracker, the flow strip and the
 * popovers agree.
 */
type Kind = GraphNode["kind"];

export const KIND_SHAPE: Record<Kind, string> = {
  agent: "rounded-full",
  code: "rounded-[3px]",
  system1: "rounded-md",
};

export const KIND_FILL: Record<Kind, string> = { agent: "bg-model", code: "bg-accent", system1: "bg-warn" };

export const KIND_TEXT: Record<Kind, string> = {
  agent: "text-model",
  code: "text-accent",
  system1: "text-warn",
};

export const KIND_NAME: Record<Kind, string> = {
  agent: "AI agent",
  code: "Tested code",
  system1: "System 1: Jev, then Claude",
};
