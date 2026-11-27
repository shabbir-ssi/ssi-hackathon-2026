import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, NoObjectGeneratedError, Output, type LanguageModel } from "ai";
import type { z } from "zod";
import { env } from "@/lib/env";
import type { RunBudget } from "../budget/run-budget";
import { ROLE_CONFIG, type AgentRole, type Tier } from "./models";
import { costUsd, worstCaseUsd } from "./prices";
import { Limiter, withRateLimitRetry } from "./throttle";

/**
 * Every model call goes through `createCaller`: structured output only, the role's temperature, token and
 * time limits, a budget hold before the call, one retry on a schema failure, then one retry on the strong
 * model for fast roles. Each attempt is reported to `onCall` (saved as a `steps` row by the workflow).
 */
export interface ModelSource {
  model: (tier: Tier) => LanguageModel;
  name: (tier: Tier) => string;
}

export interface AgentRequest<T> {
  role: AgentRole;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
}

export interface CallRecord {
  role: AgentRole;
  model: string;
  tier: Tier;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  ms: number;
  ok: boolean;
  error?: string;
}

export interface CallResult<T> extends CallRecord {
  output: T;
}

export interface CallerOptions {
  models: ModelSource;
  budget: RunBudget;
  limiter?: Limiter;
  onCall?: (record: CallRecord) => Promise<void> | void;
}

/** The LiteLLM gateway as an OpenAI-compatible provider; model ids from MODEL_FAST and MODEL_STRONG. */
export function gatewayModels(): ModelSource {
  const config = env("ai");
  const provider = createOpenAICompatible({
    name: "litellm",
    baseURL: config.LITELLM_BASE_URL,
    apiKey: config.LITELLM_API_KEY,
    // Sends the JSON schema as response_format, which LiteLLM maps to the provider's structured output.
    supportsStructuredOutputs: true,
  });
  const name = (tier: Tier) => (tier === "strong" ? config.MODEL_STRONG : config.MODEL_FAST);
  return { model: (tier) => provider.chatModel(name(tier)), name };
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message.slice(0, 300) : "unknown error";

async function attempt<T>(
  request: AgentRequest<T>,
  tier: Tier,
  options: CallerOptions,
): Promise<CallResult<T>> {
  const config = ROLE_CONFIG[request.role];
  const release = options.budget.hold(
    worstCaseUsd(tier, request.system.length + request.prompt.length, config.maxOutputTokens),
  );
  const started = Date.now();
  try {
    const result = await withRateLimitRetry(() =>
      generateText({
        model: options.models.model(tier),
        system: request.system,
        prompt: request.prompt,
        output: Output.object({ schema: request.schema }),
        temperature: config.temperature,
        maxOutputTokens: config.maxOutputTokens,
        timeout: config.timeoutMs,
        maxRetries: 0,
      }),
    );
    const usage = {
      inputTokens: result.usage.inputTokens ?? 0,
      outputTokens: result.usage.outputTokens ?? 0,
      cachedInputTokens: result.usage.inputTokenDetails.cacheReadTokens ?? 0,
    };
    const cost = costUsd(tier, usage);
    options.budget.add(cost);
    return {
      role: request.role,
      model: options.models.name(tier),
      tier,
      tokensIn: usage.inputTokens,
      tokensOut: usage.outputTokens,
      costUsd: cost,
      ms: Date.now() - started,
      ok: true,
      output: result.output as T,
    };
  } finally {
    release();
  }
}

/** Tiers to try in order: the role's tier twice, then the strong model once for fast roles. */
const plan = (tier: Tier): Tier[] => (tier === "fast" ? ["fast", "fast", "strong"] : ["strong", "strong"]);

export function createCaller(options: CallerOptions) {
  const limiter = options.limiter ?? new Limiter();
  return async function call<T>(request: AgentRequest<T>): Promise<CallResult<T>> {
    let last: unknown;
    for (const tier of plan(ROLE_CONFIG[request.role].tier)) {
      try {
        const result = await limiter.run(() => attempt(request, tier, options));
        await options.onCall?.(result);
        return result;
      } catch (error) {
        if (!NoObjectGeneratedError.isInstance(error)) throw error;
        last = error;
        const usage = error.usage;
        await options.onCall?.({
          role: request.role,
          model: options.models.name(tier),
          tier,
          tokensIn: usage?.inputTokens ?? 0,
          tokensOut: usage?.outputTokens ?? 0,
          costUsd: 0,
          ms: 0,
          ok: false,
          error: errorText(error),
        });
      }
    }
    throw last;
  };
}

export type Caller = ReturnType<typeof createCaller>;
