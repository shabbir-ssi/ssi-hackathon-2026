import { MockLanguageModelV4 } from "ai/test";
import type { ModelSource } from "@/server/ai/provider";
import type { Tier } from "@/server/ai/models";

/**
 * Recorded-response harness: a ModelSource whose models answer from a responder function instead of the
 * gateway. Tests and deterministic evals use it to run real agent code paths for $0. Each reply reports
 * fixed token counts so cost accounting is exercised too.
 */
export interface Turn {
  tier: Tier;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
  /** The reasoning effort the call sent (`reasoning_effort` on the gateway). */
  effort?: string;
}

/** May return a promise, so a test can give an agent a fixed delay (AC-48). */
export type Responder = (turn: Turn) => unknown;

/** A reply that stops at the token limit (finish reason "length"), as a long answer does on a tight cap. */
export class CutOff {
  constructor(readonly text: string) {}
}

export const RECORDED_USAGE = { inputTokens: 1000, outputTokens: 200 } as const;

type PromptPart = { role: string; content: string | { type: string; text?: string }[] };

function textOf(messages: PromptPart[], role: string): string {
  return messages
    .filter((m) => m.role === role)
    .map((m) => (typeof m.content === "string" ? m.content : m.content.map((p) => p.text ?? "").join("")))
    .join("\n");
}

function effortOf(options: unknown): { effort?: string } {
  const effort = (options as { openaiCompatible?: { reasoningEffort?: unknown } } | undefined)
    ?.openaiCompatible?.reasoningEffort;
  return typeof effort === "string" ? { effort } : {};
}

function mock(tier: Tier, respond: Responder, log: Turn[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      const messages = options.prompt as unknown as PromptPart[];
      const turn = {
        tier,
        system: textOf(messages, "system"),
        prompt: textOf(messages, "user"),
        ...(options.maxOutputTokens === undefined ? {} : { maxOutputTokens: options.maxOutputTokens }),
        ...effortOf(options.providerOptions),
      };
      log.push(turn);
      const reply: unknown = await respond(turn);
      const cut = reply instanceof CutOff;
      const text = cut ? reply.text : typeof reply === "string" ? reply : JSON.stringify(reply);
      return {
        content: [{ type: "text", text }],
        finishReason: { unified: cut ? "length" : "stop", raw: undefined },
        usage: {
          inputTokens: {
            total: RECORDED_USAGE.inputTokens,
            noCache: RECORDED_USAGE.inputTokens,
            cacheRead: 0,
            cacheWrite: undefined,
          },
          outputTokens: {
            total: RECORDED_USAGE.outputTokens,
            text: RECORDED_USAGE.outputTokens,
            reasoning: undefined,
          },
        },
        warnings: [],
      };
    },
  });
}

/** A ModelSource that replies through `respond`; `turns` records every call for assertions. */
export function recordedModels(respond: Responder): ModelSource & { turns: Turn[] } {
  const turns: Turn[] = [];
  const models = { fast: mock("fast", respond, turns), strong: mock("strong", respond, turns) };
  return { model: (tier) => models[tier], name: (tier) => `recorded-${tier}`, turns };
}

/** Routes a turn to a reply by the agent's task text (the system prompt), e.g. { "Decide which business domain": {...} }. */
export function byTask(replies: Record<string, unknown>): Responder {
  return (turn) => {
    const match = Object.entries(replies).find(([needle]) => turn.system.includes(needle));
    if (!match) throw new Error(`no recorded reply for: ${turn.system.slice(-120)}`);
    const [, reply] = match;
    return typeof reply === "function" ? (reply as Responder)(turn) : reply;
  };
}
