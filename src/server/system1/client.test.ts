import { describe, expect, it, vi } from "vitest";
import { MISSING_KEY_MESSAGE, runDev } from "../../../evals/ai/system1.dev";
import { ACT_ANSWERS, JEV_INPUT_TOKENS, jevReply } from "../../../evals/fixtures/system1/replies";
import { jevCostUsd } from "../ai/prices";
import { RunBudget } from "../budget/run-budget";
import { askJev, JEV_URL, retryAfterMs } from "./client";
import { domainRequest } from "./questions";
import { JEV_TOKEN_CAP, S1Run, type S1Gate } from "./run-state";

/** T-37 (AC-37) and T-63 (AC-63): the Jev call, its cost and caps, and the development script. No live calls. */
const request = domainRequest([
  { header: "entry", physical: "string" },
  { header: "debit", physical: "number" },
]);

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const config = (fetchImpl: typeof fetch, extra: object = {}) => ({
  apiKey: "test-key",
  model: "jev-1.14.0",
  fetch: fetchImpl,
  wait: vi.fn(async () => undefined),
  ...extra,
});

describe("askJev", () => {
  it("posts { model, state, questions } with a bearer key and reads answers and usage", async () => {
    const fetchMock = vi.fn(async () => json(jevReply(ACT_ANSWERS.domain)));
    const result = await askJev(config(fetchMock as typeof fetch), request);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(JEV_URL);
    expect(url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    expect(JSON.parse(String(init.body))).toEqual({
      model: "jev-1.14.0",
      state: request.state,
      questions: request.questions,
    });
    expect(result).toMatchObject({ ok: true, inputTokens: JEV_INPUT_TOKENS, model: "jev-1.14.0" });
    // Jev's own `choice` and `confidence` fields are dropped.
    expect(result.ok && result.answers.domain).toEqual(ACT_ANSWERS.domain.domain);
  });

  it("waits a 429's Retry-After once, capped at 1 s, then answers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ detail: "slow down" }, 429, { "retry-after": "5" }))
      .mockResolvedValueOnce(json(jevReply(ACT_ANSWERS.domain)));
    const c = config(fetchMock as typeof fetch);
    const result = await askJev(c, request);
    expect(c.wait).toHaveBeenCalledWith(1000);
    expect(result.ok).toBe(true);
    expect(retryAfterMs("0.25")).toBe(250);
    expect(retryAfterMs(null)).toBe(1000);
  });

  it("falls back after a second 429", async () => {
    const fetchMock = vi.fn(async () => json({}, 429));
    const result = await askJev(config(fetchMock as typeof fetch), request);
    expect(result).toMatchObject({ ok: false, trigger: "rate_limited" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after the timeout", async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as unknown as typeof fetch;
    const result = await askJev(config(hang, { timeoutMs: 20 }), request);
    expect(result).toMatchObject({ ok: false, trigger: "timeout" });
  });

  it("turns HTTP and network errors and invalid replies into fallback triggers, never into exceptions", async () => {
    const http = await askJev(config((async () => json({ detail: "bad" }, 400)) as typeof fetch), request);
    expect(http).toMatchObject({ ok: false, trigger: "jev_error" });
    const network = await askJev(
      config((async () => Promise.reject(new TypeError("fetch failed"))) as typeof fetch),
      request,
    );
    expect(network).toMatchObject({ ok: false, trigger: "jev_error" });
    expect(JSON.stringify(network)).not.toContain("test-key");
    const bad = jevReply({ ...ACT_ANSWERS.domain, domain: { type: "noul", noul: 0.4 } });
    const invalid = await askJev(config((async () => json(bad)) as typeof fetch), request);
    expect(invalid).toMatchObject({ ok: false, trigger: "invalid_reply", inputTokens: JEV_INPUT_TOKENS });
    const text = await askJev(config((async () => new Response("<html>")) as typeof fetch), request);
    expect(text).toMatchObject({ ok: false, trigger: "invalid_reply" });
  });
});

const gate = (open = true): S1Gate & { added: number[] } => {
  const added: number[] = [];
  return { added, open: async () => open, add: async (usd) => (added.push(usd), open) };
};

describe("System 1 cost and caps (AC-37)", () => {
  it("adds input tokens × the Jev price to the run budget and to the System 1 total", async () => {
    const budget = new RunBudget(1);
    const g = gate();
    const run = new S1Run(budget, g);
    expect(await run.admit(500)).toBeNull();
    const cost = await run.settle(500, 1_000_000);
    expect(cost).toBe(0.042);
    // Rounded to a millionth of a dollar, the precision of the numeric(12,6) columns.
    expect(jevCostUsd(412)).toBe(0.000017);
    expect(budget.spentUsd).toBe(0.042);
    expect(g.added).toEqual([0.042]);
    expect(run.tokensSent).toBe(1_000_000);
  });

  it("sends nothing more to Jev past 400,000 tokens in a run", async () => {
    const run = new S1Run(new RunBudget(1), gate());
    expect(await run.admit(100)).toBeNull();
    await run.settle(100, JEV_TOKEN_CAP - 50);
    expect(await run.admit(40)).toBeNull();
    expect(await run.admit(20)).toBe("token_cap");
  });

  it("stops at the System 1 stop, read before a request and after each addition", async () => {
    expect(await new S1Run(new RunBudget(1), gate(false)).admit(10)).toBe("s1_stop");
    let open = true;
    const flipping: S1Gate = { open: async () => true, add: async () => (open = false) };
    const run = new S1Run(new RunBudget(1), flipping);
    expect(await run.admit(10)).toBeNull();
    await run.settle(10, 100);
    expect(open).toBe(false);
    expect(await run.admit(10)).toBe("s1_stop");
  });

  it("sends the rest of the run to the typed judge after three Jev failures", async () => {
    const run = new S1Run(new RunBudget(1), gate());
    run.fail();
    run.fail();
    expect(await run.admit(1)).toBeNull();
    run.fail();
    expect(await run.admit(1)).toBe("jev_failures");
  });
});

describe("development script (AC-63)", () => {
  it("exits with a clear message and sends nothing when the key is missing", async () => {
    const lines: string[] = [];
    const fetchMock = vi.fn();
    const code = await runDev(
      {},
      { write: (l) => lines.push(l), fetch: fetchMock as unknown as typeof fetch },
    );
    expect(code).toBe(1);
    expect(lines).toEqual([MISSING_KEY_MESSAGE]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the real requests straight to Jev, prints each answer beside its label, and reads only the TypeSafe key", async () => {
    const read = new Set<string>();
    const source = new Proxy(
      { TYPESAFE_API_KEY: "test-key", LITELLM_BASE_URL: "https://gateway.example/v1" },
      {
        get: (target, key: string) => (read.add(key), target[key as keyof typeof target]),
      },
    );
    const urls: string[] = [];
    const fetchMock = (async (url: string, init: RequestInit) => {
      urls.push(url);
      const body = JSON.parse(String(init.body)) as { questions: Record<string, unknown> };
      const answers = Object.fromEntries(
        Object.entries(body.questions).map(([id, q]) => {
          const criteria = (q as { criteria?: Record<string, unknown> }).criteria;
          if ((q as { type: string }).type === "noul") return [id, { type: "noul", noul: 0.9 }];
          const options = Object.keys(criteria ?? {});
          return [
            id,
            { type: "choice", probabilities: Object.fromEntries(options.map((o, i) => [o, i ? 0 : 1])) },
          ];
        }),
      );
      return json({ model: "jev-1.14.0", answers, usage: { input_tokens: 300 } });
    }) as unknown as typeof fetch;
    const lines: string[] = [];
    const code = await runDev(source, { write: (l) => lines.push(l), fetch: fetchMock });
    expect(code).toBe(0);
    expect([...read]).toEqual(["TYPESAFE_API_KEY"]);
    expect(urls.length).toBeGreaterThan(100);
    expect(urls.every((u) => u === JEV_URL)).toBe(true);
    const output = lines.join("\n");
    expect(output).toContain("gl-journal · camelCase");
    expect(output).toContain("hr-snapshot · abbreviations · left_firm\n  label: outcome");
    expect(output).toContain("label: role=debit");
    expect(output).toContain("question · Which journal entries were posted by an unusual user?\n  label: go");
    expect(output).toMatch(/requests · 0 without an answer/);
  });
});
