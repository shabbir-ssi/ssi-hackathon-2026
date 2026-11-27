import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, NoObjectGeneratedError, Output, type LanguageModel } from "ai";
import { z } from "zod";
import { env } from "@/lib/env";
import type { RunBudget } from "../budget/run-budget";
import { ROLE_CONFIG, type AgentRole, type Tier } from "./models";
import { costUsd, gatewayCost, worstCaseUsd } from "./prices";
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
    // Plain JSON mode: the gateway's strict-schema mode forces a tool choice that Bedrock's Sonnet rejects.
    // The schema goes in the system prompt instead, and every reply is still validated against it.
    supportsStructuredOutputs: false,
  });
  const name = (tier: Tier) => (tier === "strong" ? config.MODEL_STRONG : config.MODEL_FAST);
  return { model: (tier) => provider.chatModel(name(tier)), name };
}

/** The output contract, appended after the stable prompt so prompt caching still covers the instructions. */
export function withSchema(systemPrompt: string, schema: z.ZodType): string {
  const json = JSON.stringify(z.toJSONSchema(schema, { io: "output", unrepresentable: "any" }));
  return `${systemPrompt}\n\nRespond with one JSON object only, no prose, matching this JSON Schema:\n${json}`;
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message.slice(0, 300) : "unknown error";

/** A reply that arrived (and cost tokens) but did not match the agent's schema. */
export class SchemaFailure extends Error {
  constructor(readonly record: CallRecord) {
    super(`${record.role}: ${record.error ?? "the reply did not match the schema"}`);
  }
}

/** The JSON object in a reply: tolerates code fences and stray prose around it. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text;
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in the reply");
  return JSON.parse(fenced.slice(start, end + 1));
}

function readOutput<T>(
  result: { output: unknown; text: string },
  schema: z.ZodType<T>,
): { ok: true; output: T } | { ok: false; error: string } {
  try {
    if (result.output !== undefined) return { ok: true, output: result.output as T };
  } catch {
    // The SDK could not parse the reply (e.g. fenced JSON): parse and validate it here instead.
  }
  try {
    const parsed = schema.safeParse(extractJson(result.text));
    return parsed.success
      ? { ok: true, output: parsed.data }
      : {
          ok: false,
          error: parsed.error.issues
            .slice(0, 3)
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        };
  } catch (error) {
    return { ok: false, error: `${errorText(error)} · reply starts: ${result.text.slice(0, 120)}` };
  }
}

/** One model call in JSON mode; a reply the SDK rejects comes back as unparsed text instead of throwing. */
function generate<T>(request: AgentRequest<T>, tier: Tier, options: CallerOptions) {
  const config = ROLE_CONFIG[request.role];
  return withRateLimitRetry(() =>
    generateText({
      model: options.models.model(tier),
      system: withSchema(request.system, request.schema),
      prompt: request.prompt,
      output: Output.object({ schema: request.schema }),
      temperature: config.temperature,
      maxOutputTokens: config.maxOutputTokens,
      timeout: config.timeoutMs,
      maxRetries: 0,
    }).catch((error: unknown) => {
      // The SDK may reject a mismatched reply during the call: treat it like one that failed to parse.
      if (!NoObjectGeneratedError.isInstance(error)) throw error;
      return {
        output: undefined,
        text: error.text ?? "",
        finishReason: error.finishReason ?? "unknown",
        response: { headers: error.response?.headers },
        usage: {
          inputTokens: error.usage?.inputTokens,
          outputTokens: error.usage?.outputTokens,
          inputTokenDetails: { cacheReadTokens: 0 },
        },
      };
    }),
  );
}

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
    const result = await generate(request, tier, options);
    const usage = {
      inputTokens: result.usage.inputTokens ?? 0,
      outputTokens: result.usage.outputTokens ?? 0,
      cachedInputTokens: result.usage.inputTokenDetails.cacheReadTokens ?? 0,
    };
    // The gateway's own figure when it reports one; otherwise tokens × the price table.
    const cost = gatewayCost(result.response.headers) ?? costUsd(tier, usage);
    options.budget.add(cost);
    const record: CallRecord = {
      role: request.role,
      model: options.models.name(tier),
      tier,
      tokensIn: usage.inputTokens,
      tokensOut: usage.outputTokens,
      costUsd: cost,
      ms: Date.now() - started,
      ok: true,
    };
    const read = readOutput(result, request.schema);
    if (!read.ok)
      throw new SchemaFailure({
        ...record,
        ok: false,
        error: `${read.error} (finish: ${result.finishReason})`,
      });
    return { ...record, output: read.output };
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
        if (!(error instanceof SchemaFailure)) throw error;
        last = error;
        await options.onCall?.(error.record);
      }
    }
    throw last;
  };
}

export type Caller = ReturnType<typeof createCaller>;
