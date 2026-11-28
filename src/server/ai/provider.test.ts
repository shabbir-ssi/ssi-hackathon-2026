import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BudgetError } from "@/lib/errors";
import { CutOff, recordedModels, RECORDED_USAGE } from "../../../evals/harness/recorded";
import { RunBudget } from "../budget/run-budget";
import { costUsd, gatewayCost, PRICES, worstCaseUsd } from "./prices";
import { TOKEN_LIMIT } from "./models";
import {
  createCaller,
  extractJson,
  inputTokens,
  withoutStrayClosers,
  withSchema,
  type CallRecord,
} from "./provider";

const schema = z.strictObject({ pack: z.string(), confidence: z.number() });
const request = { role: "question_guard" as const, system: "classify", prompt: "<data>…</data>", schema };

describe("extractJson", () => {
  it("reads the first object of a reply that sends two, with braces inside strings", () => {
    const reply = '{"texts":[{"id":"a5","text":"a } brace and a \\" quote"}]}\n\n{"texts":[]}';
    expect(extractJson(reply)).toEqual({ texts: [{ id: "a5", text: 'a } brace and a " quote' }] });
  });

  it("tolerates fences and prose, and refuses a reply with no complete object", () => {
    expect(extractJson('Here:\n```json\n{"ok": true}\n```')).toEqual({ ok: true });
    expect(() => extractJson('{"ok": tr')).toThrow("no JSON object");
  });

  it("drops a closing brace that closes nothing, as Haiku sent live after each typed-judge item", () => {
    // The shape recorded on 2026-11-28 (hr-kestrel, stage 2): each item closed with "}}}" instead of "}}".
    const item = (id: string) => `{"id":"${id}","answers":{"is_tenure":{"type":"noul","noul":0.02}}}}`;
    const reply = `{"items":[${item("bonus")},${item("promoted")}]}`;
    expect(extractJson(reply)).toEqual({
      items: ["bonus", "promoted"].map((id) => ({
        id,
        answers: { is_tenure: { type: "noul", noul: 0.02 } },
      })),
    });
    expect(withoutStrayClosers('{"a":"x } ] y"}]}')).toBe('{"a":"x } ] y"}');
    expect(() => extractJson('{"a":[1,2}')).toThrow();
  });
});

describe("prices", () => {
  it("computes cost from the price table, cached tokens at the cache rate", () => {
    expect(costUsd("fast", { inputTokens: 1_000_000, outputTokens: 0 })).toBe(PRICES.fast.input);
    expect(costUsd("strong", { inputTokens: 1000, outputTokens: 200, cachedInputTokens: 1000 })).toBe(
      0.00242,
    );
  });

  it("prefers the gateway's own cost header when it is present", () => {
    expect(gatewayCost({ "x-litellm-response-cost": "8.14e-05" })).toBe(0.000081);
    expect(gatewayCost({})).toBeNull();
    expect(gatewayCost(undefined)).toBeNull();
    expect(worstCaseUsd("fast", 3000, 400)).toBeGreaterThan(
      costUsd("fast", { inputTokens: 1000, outputTokens: 0 }),
    );
  });
});

describe("createCaller", () => {
  it("returns validated output and records model, tokens and cost", async () => {
    const records: CallRecord[] = [];
    const budget = new RunBudget(0.5);
    const call = createCaller({
      models: recordedModels(() => ({ pack: "hr", confidence: 0.9 })),
      budget,
      onCall: (r) => void records.push(r),
    });
    const result = await call(request);
    expect(result.output).toEqual({ pack: "hr", confidence: 0.9 });
    expect(result).toMatchObject({
      model: "recorded-fast",
      tier: "fast",
      tokensIn: RECORDED_USAGE.inputTokens,
      tokensOut: RECORDED_USAGE.outputTokens,
      ok: true,
    });
    expect(result.costUsd).toBe(costUsd("fast", RECORDED_USAGE));
    expect(budget.spentUsd).toBe(result.costUsd);
    expect(records).toHaveLength(1);
  });

  it("accepts a reply that echoes the schema marker, and never shows the marker to the model", async () => {
    const models = recordedModels(() => ({
      $schema: "https://json-schema.org/x",
      pack: "hr",
      confidence: 1,
    }));
    const call = createCaller({ models, budget: new RunBudget(0.5) });
    expect((await call(request)).output).toEqual({ pack: "hr", confidence: 1 });
    expect(models.turns).toHaveLength(1);
    expect(withSchema("x", schema)).not.toContain("$schema");
  });

  it("retries a schema failure once, then once on the strong model", async () => {
    const models = recordedModels((turn) =>
      turn.tier === "strong" ? { pack: "hr", confidence: 0.7 } : { wrong: true },
    );
    const records: CallRecord[] = [];
    const call = createCaller({ models, budget: new RunBudget(0.5), onCall: (r) => void records.push(r) });
    const result = await call(request);
    expect(models.turns.map((t) => t.tier)).toEqual(["fast", "fast", "strong"]);
    expect(records.map((r) => r.ok)).toEqual([false, false, true]);
    expect(result.tier).toBe("strong");
  });

  it("retries a cut-off reply but never asks for more than the 20k-token limit", async () => {
    let attempts = 0;
    const models = recordedModels(() =>
      ++attempts < 2 ? new CutOff('{"pack":"h') : { pack: "hr", confidence: 0.8 },
    );
    const call = createCaller({ models, budget: new RunBudget(0.5) });
    const result = await call(request);
    expect(models.turns.map((t) => t.maxOutputTokens)).toEqual([TOKEN_LIMIT, TOKEN_LIMIT]);
    expect(result.output).toEqual({ pack: "hr", confidence: 0.8 });
  });

  it("refuses an input over the 20k-token limit before calling or holding budget", async () => {
    const models = recordedModels(() => ({ pack: "hr", confidence: 1 }));
    const budget = new RunBudget(0.5);
    const call = createCaller({ models, budget });
    const huge = { ...request, prompt: "x".repeat(TOKEN_LIMIT * 3 + 300) };
    expect(inputTokens(huge)).toBeGreaterThan(TOKEN_LIMIT);
    await expect(call(huge)).rejects.toThrow(/over the 20,000-token limit/);
    expect(models.turns).toHaveLength(0);
    expect(budget.spentUsd).toBe(0);
  });

  it("records a timed-out or failed call, with its error, before the error stops the run", async () => {
    const records: CallRecord[] = [];
    const models = recordedModels(() => {
      throw new Error("The operation was aborted due to timeout");
    });
    const call = createCaller({ models, budget: new RunBudget(0.5), onCall: (r) => void records.push(r) });
    await expect(call(request)).rejects.toThrow("aborted due to timeout");
    expect(records).toEqual([
      expect.objectContaining({ ok: false, tier: "fast", error: expect.stringMatching(/timeout/) }),
    ]);
  });

  it("does not make a call that could take the run past its cap", async () => {
    const models = recordedModels(() => ({ pack: "hr", confidence: 1 }));
    const call = createCaller({ models, budget: new RunBudget(0.000001) });
    await expect(call(request)).rejects.toBeInstanceOf(BudgetError);
    expect(models.turns).toHaveLength(0);
  });
});
