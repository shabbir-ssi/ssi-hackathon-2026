import "server-only";
import { z } from "zod";
import { conform } from "./answers";
import type { FallbackTrigger, S1Answers, S1Request } from "./types";

/**
 * The Jev call (spec §5.10.1, §5.10.6): `POST /v1/systemone` with the built-in `fetch`, straight from the server
 * and never through the LiteLLM gateway. 1.5 s per attempt; a 429 waits its Retry-After once (capped at 1 s)
 * and tries once more. It never throws: every failure comes back as a fallback trigger, so the typed judge can
 * answer the same request. Error text never carries the key or the request.
 */
export const JEV_URL = "https://api.typesafe.ai/v1/systemone";
export const JEV_TIMEOUT_MS = 1500;
export const JEV_RETRY_CAP_MS = 1000;

export interface JevConfig {
  apiKey: string;
  model: string;
  url?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
}

export type JevResult =
  | { ok: true; answers: S1Answers; model: string; inputTokens: number; ms: number }
  | {
      ok: false;
      trigger: Extract<FallbackTrigger, "jev_error" | "timeout" | "rate_limited" | "invalid_reply">;
      error: string;
      /** Tokens billed even though the reply was unusable (an invalid reply still costs its input). */
      inputTokens: number;
      ms: number;
    };

const replySchema = z.object({
  model: z.string().optional(),
  answers: z.unknown(),
  usage: z.object({ input_tokens: z.number().int().nonnegative() }).partial().optional(),
});

const defaultWait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Milliseconds to wait from a Retry-After header in seconds, capped at 1 s (absent or unreadable: the cap). */
export function retryAfterMs(header: string | null): number {
  const seconds = header === null || header.trim() === "" ? Number.NaN : Number(header);
  return Number.isFinite(seconds) && seconds >= 0
    ? Math.min(seconds * 1000, JEV_RETRY_CAP_MS)
    : JEV_RETRY_CAP_MS;
}

function post(config: JevConfig, request: S1Request): Promise<Response> {
  const doFetch = config.fetch ?? fetch;
  return doFetch(config.url ?? JEV_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: config.model, state: request.state, questions: request.questions }),
    signal: AbortSignal.timeout(config.timeoutMs ?? JEV_TIMEOUT_MS),
  });
}

const isTimeout = (error: unknown) =>
  error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");

type Failure = Extract<JevResult, { ok: false }>;
const failure = (trigger: Failure["trigger"], error: string, started: number, inputTokens = 0): Failure => ({
  ok: false,
  trigger,
  error,
  inputTokens,
  ms: Date.now() - started,
});

async function readReply(
  config: JevConfig,
  request: S1Request,
  res: Response,
  started: number,
): Promise<JevResult> {
  if (!res.ok) return failure("jev_error", `Jev answered HTTP ${res.status}`, started);
  const body = replySchema.safeParse(await res.json());
  if (!body.success) return failure("invalid_reply", "Jev's reply did not have the expected shape", started);
  const inputTokens = body.data.usage?.input_tokens ?? 0;
  const answers = conform(request, body.data.answers);
  if (!answers.ok)
    return failure(
      "invalid_reply",
      `Jev's answers failed the schema: ${answers.error}`,
      started,
      inputTokens,
    );
  return {
    ok: true,
    answers: answers.answers,
    model: body.data.model ?? config.model,
    inputTokens,
    ms: Date.now() - started,
  };
}

/** One Jev request: at most two attempts, the second only after one 429. */
export async function askJev(config: JevConfig, request: S1Request): Promise<JevResult> {
  const started = Date.now();
  try {
    let res = await post(config, request);
    if (res.status === 429) {
      await (config.wait ?? defaultWait)(retryAfterMs(res.headers.get("retry-after")));
      res = await post(config, request);
      if (res.status === 429)
        return failure("rate_limited", "Jev is rate-limiting requests (429 after one wait)", started);
    }
    return await readReply(config, request, res, started);
  } catch (error) {
    if (isTimeout(error))
      return failure(
        "timeout",
        `Jev did not answer within ${config.timeoutMs ?? JEV_TIMEOUT_MS} ms`,
        started,
      );
    const name = error instanceof Error ? error.name : "unknown";
    return failure(
      error instanceof SyntaxError ? "invalid_reply" : "jev_error",
      `Jev request failed (${name})`,
      started,
    );
  }
}
