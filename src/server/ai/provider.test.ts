import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BudgetError } from "@/lib/errors";
import { CutOff, recordedModels, RECORDED_USAGE } from "../../../evals/harness/recorded";
import { RunBudget } from "../budget/run-budget";
import { costUsd, gatewayCost, PRICES, worstCaseUsd } from "./prices";
import { createCaller, type CallRecord } from "./provider";

const schema = z.strictObject({ pack: z.string(), confidence: z.number() });
const request = { role: "domain_classifier" as const, system: "classify", prompt: "<data>…</data>", schema };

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

  it("doubles the token limit once after a reply is cut off at the limit", async () => {
    const models = recordedModels((turn) =>
      turn.maxOutputTokens === 800 ? { pack: "hr", confidence: 0.8 } : new CutOff('{"pack":"h'),
    );
    const call = createCaller({ models, budget: new RunBudget(0.5) });
    const result = await call(request);
    expect(models.turns.map((t) => t.maxOutputTokens)).toEqual([400, 800]);
    expect(result.output).toEqual({ pack: "hr", confidence: 0.8 });
  });

  it("does not make a call that could take the run past its cap", async () => {
    const models = recordedModels(() => ({ pack: "hr", confidence: 1 }));
    const call = createCaller({ models, budget: new RunBudget(0.000001) });
    await expect(call(request)).rejects.toBeInstanceOf(BudgetError);
    expect(models.turns).toHaveLength(0);
  });
});
