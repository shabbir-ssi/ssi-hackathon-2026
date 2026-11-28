import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, NoObjectGeneratedError, Output, type LanguageModel } from "ai";
import { z } from "zod";
import { env } from "@/lib/env";
import { TooLargeError } from "@/lib/errors";
import type { RunBudget } from "../budget/run-budget";
import { effortOf, ROLE_CONFIG, TOKEN_LIMIT, type AgentRole, type Tier } from "./models";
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
  /** Run this call on another tier than the role's (a Sonnet redo of a Haiku role, a Sonnet tie-break). */
  tier?: Tier;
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
  // Without the `$schema` marker: a model shown it sometimes echoes it as a key (seen live on 2026-11-28).
  const { $schema: _marker, ...shape } = z.toJSONSchema(schema, { io: "output", unrepresentable: "any" });
  const json = JSON.stringify(shape);
  return `${systemPrompt}\n\nRespond with one JSON object only, no prose, matching this JSON Schema:\n${json}`;
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message.slice(0, 300) : "unknown error";

/** A reply that arrived (and cost tokens) but did not match the agent's schema. */
export class SchemaFailure extends Error {
  constructor(
    readonly record: CallRecord,
    /** True when the reply stopped at the token limit, so a retry should allow a longer one. */
    readonly cutOff = false,
  ) {
    super(`${record.role}: ${record.error ?? "the reply did not match the schema"}`);
  }
}

/** Where the JSON object that opens at `start` closes (string-aware), or -1 when it never does. */
function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}" && --depth === 0) return i;
  }
  return -1;
}

/** A string's characters from `i` (just after its opening quote) up to and including its closing quote. */
function stringFrom(text: string, i: number): string {
  let j = i;
  while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
  return text.slice(i, j + 1);
}

const CLOSER: Record<string, string> = { "{": "}", "[": "]" };

/**
 * The first JSON value from `text` with every closing bracket that closes nothing open dropped. Seen live on
 * 2026-11-28: Haiku, answering several typed-judge items, closed each item with one brace too many.
 */
export function withoutStrayClosers(text: string): string {
  const open: string[] = [];
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? "";
    if (ch === '"') {
      const rest = stringFrom(text, i + 1);
      out += ch + rest;
      i += rest.length;
    } else if (CLOSER[ch]) {
      open.push(CLOSER[ch]);
      out += ch;
    } else if (ch === "}" || ch === "]") {
      if (open.at(-1) !== ch) continue;
      open.pop();
      out += ch;
      if (open.length === 0) return out;
    } else out += ch;
  }
  return out;
}

/**
 * The first JSON object in a reply: tolerates code fences, stray prose around it and a second object after it
 * (seen live on 2026-11-28: the restater sent two objects one after the other, and parsing both failed). A
 * reply that still does not parse is read once more with its stray closing brackets dropped; the result is
 * validated against the agent's schema like any other.
 */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text;
  const start = fenced.indexOf("{");
  const end = start < 0 ? -1 : objectEnd(fenced, start);
  if (end < 0) throw new Error("no JSON object in the reply");
  try {
    return JSON.parse(fenced.slice(start, end + 1));
  } catch (error) {
    const repaired = withoutStrayClosers(fenced.slice(start));
    try {
      return JSON.parse(repaired);
    } catch {
      throw error;
    }
  }
}

/** A top-level `$schema` key echoed from the prompt carries no answer: it is dropped before validation. */
function withoutMarker(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("$schema" in value)) return value;
  const { $schema: _marker, ...rest } = value as Record<string, unknown>;
  return rest;
}

function readOutput<T>(
  result: { output: unknown; text: string },
  schema: z.ZodType<T>,
): { ok: true; output: T } | { ok: false; error: string } {
  let candidate: unknown;
  try {
    candidate = result.output;
  } catch {
    // The SDK could not parse the reply (e.g. fenced JSON or prose first): parse the text here instead.
  }
  try {
    const parsed = schema.safeParse(withoutMarker(candidate ?? extractJson(result.text)));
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
function generate<T>(request: AgentRequest<T>, tier: Tier, options: CallerOptions, maxOutputTokens: number) {
  const config = ROLE_CONFIG[request.role];
  return withRateLimitRetry(() =>
    generateText({
      model: options.models.model(tier),
      system: withSchema(request.system, request.schema),
      prompt: request.prompt,
      // JSON mode without a schema (the gateway can't enforce one); readOutput validates every reply.
      output: Output.json(),
      temperature: config.temperature,
      // Sent as `reasoning_effort`, the field the gateway validated and forwarded in the step 1 check (§9 #27).
      providerOptions: { openaiCompatible: { reasoningEffort: effortOf(request.role, tier) } },
      maxOutputTokens,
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

/** Rough token count of a request (3 characters per token, the same estimate the budget hold uses). */
export const inputTokens = (request: AgentRequest<unknown>) =>
  Math.ceil((withSchema(request.system, request.schema).length + request.prompt.length) / 3);

/** Every call may read at most TOKEN_LIMIT tokens: a larger input fails fast with a plain message. */
function checkInput(request: AgentRequest<unknown>): void {
  const tokens = inputTokens(request);
  if (tokens > TOKEN_LIMIT) {
    throw new TooLargeError(
      `${request.role}: the input is about ${tokens.toLocaleString("en-US")} tokens, over the ${TOKEN_LIMIT.toLocaleString("en-US")}-token limit per agent call.`,
    );
  }
}

/**
 * A call that failed without a usable reply (timeout, gateway or network error). It carries the attempt's record
 * so it is still saved (and shown in the live activity) before the original error stops the run.
 */
export class CallFailure extends Error {
  constructor(
    readonly record: CallRecord,
    readonly original: unknown,
  ) {
    super(record.error ?? "the call failed");
  }
}

/** The record of an attempt that produced no reply: no tokens or cost are known, only the time and the error. */
function failedRecord(
  base: Pick<CallRecord, "role" | "model" | "tier">,
  started: number,
  error: unknown,
): CallRecord {
  return {
    ...base,
    tokensIn: 0,
    tokensOut: 0,
    costUsd: 0,
    ms: Date.now() - started,
    ok: false,
    error: errorText(error),
  };
}

async function attempt<T>(
  request: AgentRequest<T>,
  tier: Tier,
  options: CallerOptions,
  maxOutputTokens: number,
): Promise<CallResult<T>> {
  const release = options.budget.hold(
    worstCaseUsd(tier, request.system.length + request.prompt.length, maxOutputTokens),
  );
  const started = Date.now();
  try {
    const result = await generate(request, tier, options, maxOutputTokens).catch((error: unknown) => {
      throw new CallFailure(
        failedRecord({ role: request.role, model: options.models.name(tier), tier }, started, error),
        error,
      );
    });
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
      throw new SchemaFailure(
        { ...record, ok: false, error: `${read.error} (finish: ${result.finishReason})` },
        result.finishReason === "length",
      );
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
    checkInput(request as AgentRequest<unknown>);
    const config = ROLE_CONFIG[request.role];
    let last: unknown;
    let limit = config.maxOutputTokens;
    for (const tier of plan(request.tier ?? config.tier)) {
      try {
        const result = await limiter.run(() => attempt(request, tier, options, limit));
        await options.onCall?.(result);
        return result;
      } catch (error) {
        if (error instanceof CallFailure) {
          await options.onCall?.(error.record);
          throw error.original;
        }
        if (!(error instanceof SchemaFailure)) throw error;
        last = error;
        // A reply cut off at the limit gets one doubled limit on the next attempt (never above TOKEN_LIMIT).
        if (error.cutOff) limit = Math.min(config.maxOutputTokens * 2, TOKEN_LIMIT);
        await options.onCall?.(error.record);
      }
    }
    throw last;
  };
}

export type Caller = ReturnType<typeof createCaller>;
