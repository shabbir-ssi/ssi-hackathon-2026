import { describe, expect, it } from "vitest";
import { askReplies, ORDERS_CUBE, ordersDataset, type AskScript } from "../../../evals/harness/ask-fixture";
import { recordedModels } from "../../../evals/harness/recorded";
import { TYPED_JUDGE_TASK, type Overrides } from "../../../evals/harness/typed-judge";
import { createCaller } from "../ai/provider";
import { CAPS, RunBudget } from "../budget/run-budget";
import { createSystem1 } from "../system1/judge";
import { askPipeline } from "./ask";

/** T-45 (AC-45): System 1's router after code's screen and the value linker; the guard runs on anything but "go". */
const dataset = await ordersDataset();
const [first] = dataset.tables;
if (!first) throw new Error("no table");
const table = first;

const GUARD = "Decide how to handle a question";
const noul = (p: number) => ({ type: "noul" as const, noul: p });
const only =
  (question: string, p: number): Overrides =>
  (_item, q) =>
    q === question ? noul(p) : undefined;

async function askRouted(question: string, script: AskScript = {}) {
  const models = recordedModels(askReplies(script));
  const budget = new RunBudget(CAPS.question);
  const call = createCaller({ models, budget });
  const s1 = createSystem1({
    call,
    budget,
    gate: { open: async () => true, add: async () => true },
    config: { apiKey: null, model: "jev-1.14.0", disabled: "missing_key" },
  });
  const input = { question, dataset, table, def: ORDERS_CUBE, metrics: [], privacy: false };
  const answer = await askPipeline(call, input, s1);
  return { answer, turns: models.turns };
}

const guarded = (turns: { system: string }[]) => turns.filter((t) => t.system.includes(GUARD)).length;

describe("the question router (T-45)", () => {
  it("sends a clear 'go' straight to the two keys, with no question guard", async () => {
    const { answer, turns } = await askRouted("What was total revenue?");
    expect(turns[0]?.system).toContain(TYPED_JUDGE_TASK);
    expect(guarded(turns)).toBe(0);
    expect(answer.verifiedBy).toBe("two_keys");
    expect(answer.route).toEqual([
      expect.objectContaining({ job: "route", answer: "go", band: "act", source: "claude" }),
    ]);
  });

  it.each([
    ["one_person", 0.9],
    ["changes_rules", 0.8],
    ["answerable", 0.2],
    ["clear", 0.3],
  ])("sends a confident 'no go' (%s = %s) to the guard, which writes the reply", async (q, p) => {
    const { answer, turns } = await askRouted("What was total revenue?", { router: only(q, p) });
    expect(guarded(turns)).toBe(1);
    expect(answer.route?.[0]).toMatchObject({ answer: "no_go", band: "act", resolvedBy: "question_guard" });
    // System 1 never refuses on its own: the guard said ok, so the keys answered.
    expect(answer.verifiedBy).toBe("two_keys");
  });

  it("sends an unsure router answer (a hand-off) to the guard", async () => {
    const { answer, turns } = await askRouted("What was total revenue?", { router: only("clear", 0.5) });
    expect(guarded(turns)).toBe(1);
    expect(answer.route?.[0]).toMatchObject({ band: "hand_off", resolvedBy: "question_guard" });
  });

  it("goes to the guard when the router cannot be answered at all", async () => {
    const replies = askReplies();
    const models = recordedModels((turn) => {
      if (turn.system.includes(TYPED_JUDGE_TASK)) throw new Error("gateway timeout");
      return replies(turn);
    });
    const budget = new RunBudget(CAPS.question);
    const call = createCaller({ models, budget });
    const s1 = createSystem1({
      call,
      budget,
      gate: { open: async () => true, add: async () => true },
      config: { apiKey: null, model: "jev-1.14.0", disabled: "kill_switch" },
    });
    const input = {
      question: "What was total revenue?",
      dataset,
      table,
      def: ORDERS_CUBE,
      metrics: [],
      privacy: false,
    };
    const answer = await askPipeline(call, input, s1);
    expect(guarded(models.turns)).toBe(1);
    expect(answer.route?.[0]).toMatchObject({ band: "hand_off", probability: 0 });
    expect(answer.verifiedBy).toBe("two_keys");
  });

  it("lets the guard refuse after a 'no go', and answers an audit question listing records", async () => {
    const refuse = {
      decision: "refuse",
      reason: "one person",
      clarify: null,
      alternative: "Revenue by region",
    };
    const refused = await askRouted("What did our top buyer spend?", {
      router: only("one_person", 0.9),
      guard: refuse,
    });
    expect(refused.answer.verifiedBy).toBe("refused");
    const listing = await askRouted("Which orders were posted by an unusual user?", {
      router: only("one_person", 0.1),
    });
    expect(listing.answer.verifiedBy).not.toBe("refused");
    expect(guarded(listing.turns)).toBe(0);
  });

  it("never asks the router a question code already refused", async () => {
    const { answer, turns } = await askRouted("What did Ana Ortiz spend?");
    expect(answer.verifiedBy).toBe("refused");
    expect(turns).toHaveLength(0);
  });
});
