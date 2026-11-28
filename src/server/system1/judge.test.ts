import { afterEach, describe, expect, it, vi } from "vitest";
import { recordedModels, type Turn } from "../../../evals/harness/recorded";
import { ACT_ANSWERS, jevReply, JEV_INPUT_TOKENS, n } from "../../../evals/fixtures/system1/replies";
import type { Table } from "@/engine/dataset/types";
import { BudgetError } from "@/lib/errors";
import { profileColumn } from "@/engine/profile/column";
import { createCaller, type CallRecord } from "../ai/provider";
import { RunBudget } from "../budget/run-budget";
import { system1Config, type S1Config } from "./config";
import { createSystem1 } from "./judge";
import {
  checkClaims,
  judgeApplicability,
  judgeColumns,
  judgeDomain,
  judgeOutcome,
  raisesSecurityItem,
  routeQuestion,
  screenInjection,
  type ColumnInput,
} from "./jobs";
import type { S1StepRow } from "./records";
import type { S1Gate } from "./run-state";
import type { S1Answers, S1Judgement } from "./types";

/** T-32 (System 1 part), T-33 (AC-33) and T-34 (AC-34), on recorded replies from both answerers. */
type Answers = Record<string, unknown>;
type Questions = Record<string, { type: string }>;

/** Which job a request is, from its question ids. */
function kindOf(questions: Questions): keyof typeof ACT_ANSWERS {
  if ("fits_supported" in questions) return "domain";
  if ("measures" in questions) return "column";
  if ("positive_value" in questions) return "outcome";
  if ("applies" in questions) return "applicability";
  if ("supported" in questions) return "claim";
  return "route";
}

const recorded = (questions: Questions): Answers =>
  Object.fromEntries(Object.keys(questions).map((id) => [id, ACT_ANSWERS[kindOf(questions)][id]]));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface JudgeItem {
  id: string;
  state: unknown;
  questions: Questions;
}

const itemsOf = (turn: Turn): JudgeItem[] => {
  const body = /<data name="request">\n([\s\S]*)\n<\/data>/.exec(turn.prompt)?.[1] ?? "{}";
  return (JSON.parse(body) as { items: JudgeItem[] }).items;
};

interface Setup {
  jev?: (body: { questions: Questions; state: unknown }) => Response | Promise<Response>;
  judge?: (item: JudgeItem) => Answers | undefined;
  /** Replaces the whole typed-judge reply. */
  judgeRaw?: () => unknown;
  config?: Partial<S1Config>;
  cap?: number;
  gate?: S1Gate;
}

function setup(o: Setup = {}) {
  const budget = new RunBudget(o.cap ?? 1);
  const models = recordedModels((turn) =>
    o.judgeRaw
      ? o.judgeRaw()
      : {
          items: itemsOf(turn).map((i) => ({
            id: i.id,
            answers: (o.judge ?? ((x) => recorded(x.questions)))(i),
          })),
        },
  );
  const calls: CallRecord[] = [];
  const call = createCaller({ models, budget, onCall: (r) => void calls.push(r) });
  const rows: S1StepRow[] = [];
  const bodies: { questions: Questions; state: unknown }[] = [];
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { questions: Questions; state: unknown };
    bodies.push(body);
    return o.jev ? o.jev(body) : json(jevReply(recorded(body.questions) as S1Answers));
  });
  const gate = o.gate ?? { open: async () => true, add: async () => true };
  const config: S1Config = { apiKey: "test-key", model: "jev-1.14.0", disabled: null, ...o.config };
  const s1 = createSystem1({
    call,
    budget,
    gate,
    sink: (r) => void rows.push(r),
    config,
    fetch: fetchMock as unknown as typeof fetch,
    wait: async () => undefined,
  });
  return { s1, rows, calls, fetchMock, bodies, models, budget };
}

const table: Table = {
  id: "journal",
  origin: "journal.csv",
  rows: 6,
  locator: { kind: "line", headerLine: 1 },
  columns: [{ id: "debit", header: "debit", physical: "number" }],
  values: [[10, 20, 30, 40, 50, 60]],
};
const debit: ColumnInput = {
  id: "journal.debit",
  profile: profileColumn(table, 0),
  values: table.values[0] ?? [],
};

type S1 = ReturnType<typeof setup>["s1"];
const JOBS: Record<keyof typeof ACT_ANSWERS, (s1: S1) => Promise<S1Judgement[]>> = {
  domain: (s1) => judgeDomain(s1, "journal", [{ header: "debit", physical: "number" }]),
  column: (s1) => judgeColumns(s1, "ledger", [debit]),
  outcome: (s1) => judgeOutcome(s1, "staff.left", "left", ["Yes", "No"]),
  applicability: (s1) =>
    judgeApplicability(s1, [{ ...debit, finding: "f-1", check: "benford", title: "Benford's law" }]),
  claim: (s1) =>
    checkClaims(s1, [{ id: "s-1", sentence: "Debits equal credits.", facts: ["Debits equal credits."] }]),
  route: (s1) =>
    routeQuestion(s1, "What is the net balance?", { columns: ["debit"], metrics: ["net balance"] }),
};

const comparable = (js: S1Judgement[]) =>
  js.map(({ job, subject, answer, probability, band }) => ({ job, subject, answer, probability, band }));

afterEach(() => vi.restoreAllMocks());

describe("one request, two answerers (AC-33)", () => {
  for (const [job, run] of Object.entries(JOBS)) {
    it(`${job}: Jev's and the typed judge's equal probabilities give the same result`, async () => {
      const byJev = setup();
      const jev = await run(byJev.s1);
      const byClaude = setup({ config: { disabled: "kill_switch" } });
      const claude = await run(byClaude.s1);
      expect(jev.length).toBeGreaterThan(0);
      expect(jev.every((j) => j.source === "jev" && j.band !== "hand_off")).toBe(true);
      expect(claude.every((j) => j.source === "claude")).toBe(true);
      expect(comparable(claude)).toEqual(comparable(jev));
      // The typed judge received the identical request Jev was sent.
      const [turn] = byClaude.models.turns;
      expect(itemsOf(turn as Turn).map((i) => ({ state: i.state, questions: i.questions }))).toEqual(
        byJev.bodies.map((b) => ({ state: b.state, questions: b.questions })),
      );
      expect(byClaude.calls.map((c) => c.role)).toEqual(["typed_judge"]);
    });
  }
});

const claimJudgement = async (o: Setup) => {
  const env = setup(o);
  const [j] = await JOBS.claim(env.s1);
  return { ...env, j };
};
const triggers = (rows: S1StepRow[]) =>
  rows.filter((r) => r.type === "system1.fallback").map((r) => r.data.trigger);

describe("fallback triggers (AC-34)", () => {
  it("a Jev error", async () => {
    const { j, rows } = await claimJudgement({ jev: () => json({ detail: "boom" }, 500) });
    expect(j).toMatchObject({ source: "claude", band: "act" });
    expect(triggers(rows)).toEqual(["jev_error"]);
  });

  it("no reply within 1.5 s", async () => {
    const hang = (_body: unknown) => new Promise<Response>(() => undefined);
    const { s1, rows } = setup({ jev: hang });
    // The judge's fetch is aborted by the client's own 1.5 s timeout.
    const realFetch = s1.options.fetch;
    s1.options.fetch = ((url: string, init: RequestInit) =>
      Promise.race([
        (realFetch as typeof fetch)(url, init),
        new Promise<Response>((_r, reject) =>
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
        ),
      ])) as typeof fetch;
    const started = Date.now();
    const [j] = await JOBS.claim(s1);
    expect(Date.now() - started).toBeGreaterThanOrEqual(1400);
    expect(j?.source).toBe("claude");
    expect(triggers(rows)).toEqual(["timeout"]);
  });

  it("a 429 after one wait, and the rest of that stage goes to the typed judge", async () => {
    const env = setup({ jev: () => json({}, 429) });
    const sentences = Array.from({ length: 10 }, (_, i) => ({ id: `s-${i}`, sentence: "x", facts: [] }));
    const js = await checkClaims(env.s1, sentences);
    expect(js.every((j) => j.source === "claude")).toBe(true);
    // Eight run at once, each waiting once; the two queued behind them skip Jev.
    expect(env.fetchMock).toHaveBeenCalledTimes(16);
    expect(triggers(env.rows).filter((t) => t === "rate_limited")).toHaveLength(10);
    // The stage's ten items go to the typed judge in four calls side by side (§9 #72), not one per item.
    expect(env.models.turns).toHaveLength(4);
  });

  it("an answer in the review band: the typed judge answers and Jev's answer is kept beside it", async () => {
    const { j, rows } = await claimJudgement({
      jev: (b) => json(jevReply({ ...(recorded(b.questions) as S1Answers), supported: n(0.5) })),
    });
    expect(j).toMatchObject({
      source: "claude",
      band: "act",
      probability: 0.9,
      also: { source: "jev", probability: 0.5 },
    });
    expect(triggers(rows)).toEqual(["review_band"]);
  });

  it("SYSTEM1_MODE=off sends every typed question to the typed judge and calls Jev never", async () => {
    const { j, fetchMock, rows } = await claimJudgement({ config: { disabled: "kill_switch" } });
    expect(j?.source).toBe("claude");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(triggers(rows)).toEqual(["kill_switch"]);
    expect(system1Config({ SYSTEM1_MODE: "off", TYPESAFE_API_KEY: "k" }).disabled).toBe("kill_switch");
  });

  it("a missing TYPESAFE_API_KEY behaves like off and is logged once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const config = system1Config({});
    expect(system1Config({ TYPESAFE_API_KEY: "" }).disabled).toBe("missing_key");
    expect(warn.mock.calls.filter(([line]) => String(line).includes("system1.key_missing"))).toHaveLength(1);
    expect(String(warn.mock.calls[0]?.[0])).not.toContain("TYPESAFE_API_KEY=");
    const { j, fetchMock, rows } = await claimJudgement({ config });
    expect(j?.source).toBe("claude");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(triggers(rows)).toEqual(["missing_key"]);
  });

  it("three Jev failures send the rest of the run's typed questions to the typed judge", async () => {
    const env = setup({ jev: () => json({}, 503) });
    await checkClaims(
      env.s1,
      [1, 2, 3].map((i) => ({ id: `s-${i}`, sentence: "x", facts: [] })),
    );
    expect(env.fetchMock).toHaveBeenCalledTimes(3);
    const [later] = await routeQuestion(env.s1, "What is revenue?", { columns: [], metrics: [] });
    expect(env.fetchMock).toHaveBeenCalledTimes(3);
    expect(later?.source).toBe("claude");
    expect(triggers(env.rows).at(-1)).toBe("jev_failures");
  });

  it("the System 1 stop and the per-run token cap send typed questions to the typed judge", async () => {
    const closed = await claimJudgement({ gate: { open: async () => false, add: async () => false } });
    expect(closed.j?.source).toBe("claude");
    expect(triggers(closed.rows)).toEqual(["s1_stop"]);
    const env = setup();
    await env.s1.run.settle(0, 399_990);
    const [j] = await JOBS.claim(env.s1);
    expect(j?.source).toBe("claude");
    expect(triggers(env.rows)).toEqual(["token_cap"]);
  });
});

describe("the ladder after the typed judge (AC-34, AC-35)", () => {
  it("a typed judge answer still in the review band becomes hand_off", async () => {
    const { j } = await claimJudgement({
      jev: () => json({}, 500),
      judge: (i) => ({ ...recorded(i.questions), supported: n(0.6) }),
    });
    expect(j).toMatchObject({ band: "hand_off", source: "claude" });
  });

  it("a typed judge item that fails the schema is handed off; the other items keep their answers", async () => {
    const env = setup({
      config: { disabled: "kill_switch" },
      judge: (i) =>
        i.id === "s-1"
          ? { ...recorded(i.questions), supported: { type: "choice", probabilities: { yes: 1 } } }
          : recorded(i.questions),
    });
    const js = await checkClaims(
      env.s1,
      [1, 2].map((i) => ({ id: `s-${i}`, sentence: "x", facts: [] })),
    );
    expect(js.map((j) => [j.subject, j.band])).toEqual([
      ["s-1", "hand_off"],
      ["s-2", "act"],
    ]);
  });

  it("an unusable typed judge reply is retried as any agent call, then every item is handed off", async () => {
    const env = setup({ config: { disabled: "kill_switch" }, judgeRaw: () => "not json" });
    const js = await checkClaims(env.s1, [{ id: "s-1", sentence: "x", facts: [] }]);
    expect(js).toMatchObject([{ band: "hand_off", probability: 0 }]);
    expect(env.calls.map((c) => [c.role, c.tier, c.ok])).toEqual([
      ["typed_judge", "fast", false],
      ["typed_judge", "fast", false],
      ["typed_judge", "strong", false],
    ]);
  });

  it("all the items that need the typed judge go in one Claude call", async () => {
    const env = setup({ jev: () => json({}, 500) });
    await checkClaims(
      env.s1,
      [1, 2].map((i) => ({ id: `s-${i}`, sentence: "x", facts: [] })),
    );
    expect(env.models.turns).toHaveLength(1);
    expect(itemsOf(env.models.turns[0] as Turn).map((i) => i.id)).toEqual(["s-1", "s-2"]);
  });

  it("a larger stage is split into up to four typed-judge calls of about equal size, every item once", async () => {
    const env = setup({ config: { disabled: "kill_switch" } });
    const items = Array.from({ length: 14 }, (_, i) => ({ id: `s-${i + 1}`, sentence: "x", facts: [] }));
    const js = await checkClaims(env.s1, items);
    const sizes = env.models.turns.map((t) => itemsOf(t as Turn).length);
    expect(sizes).toEqual([4, 4, 4, 2]);
    expect(env.models.turns.flatMap((t) => itemsOf(t as Turn).map((i) => i.id))).toEqual(
      items.map((i) => i.id),
    );
    expect(js.every((j) => j.band === "act" && j.source === "claude")).toBe(true);
  });

  it("the run's spending cap still stops the run", async () => {
    const env = setup({ config: { disabled: "kill_switch" }, cap: 0.000001 });
    await expect(JOBS.claim(env.s1)).rejects.toBeInstanceOf(BudgetError);
  });
});

describe("budget and records", () => {
  it("adds each Jev request's cost to the run budget and records it as a steps row", async () => {
    const added: number[] = [];
    const env = setup({ gate: { open: async () => true, add: async (usd) => (added.push(usd), true) } });
    const [j] = await JOBS.claim(env.s1);
    expect(env.budget.spentUsd).toBe(0.000017);
    expect(added).toEqual([0.000017]);
    expect(env.rows).toEqual([
      expect.objectContaining({
        type: "system1.judged",
        agent: "system1:claim",
        model: "jev-1.14.0",
        tokensIn: JEV_INPUT_TOKENS,
        costUsd: 0.000017,
        data: expect.objectContaining({ subject: "s-1", judgements: [j], trigger: null }),
      }),
    ]);
  });

  it("puts the typed judge's own cost in the run budget too", async () => {
    const env = setup({ config: { disabled: "kill_switch" } });
    await JOBS.claim(env.s1);
    expect(env.budget.spentUsd).toBeGreaterThan(0);
    expect(env.calls[0]?.costUsd).toBe(env.budget.spentUsd);
  });
});

describe("injection screen inside the column request (AC-32)", () => {
  it("from 0.30 the column is re-read with the header withheld and no samples, and its samples are withheld", async () => {
    let calls = 0;
    const env = setup({
      jev: (b) =>
        json(
          jevReply({ ...(recorded(b.questions) as S1Answers), instruction_like: n(calls++ ? 0.01 : 0.45) }),
        ),
    });
    const js = await judgeColumns(env.s1, "ledger", [debit]);
    expect(env.bodies).toHaveLength(2);
    expect(env.bodies[1]?.state).toMatchObject({ column: { header: "[withheld]", samples: [] } });
    const withheld = screenInjection(js);
    expect(withheld).toMatchObject([
      { job: "injection", subject: "journal.debit", probability: 0.45, answer: true },
    ]);
    expect(raisesSecurityItem(withheld[0] as S1Judgement)).toBe(false);
    expect(js.filter((j) => j.job === "column")).toHaveLength(7);
  });

  it("from 0.70 a Security item marked AI judgement is raised", async () => {
    let calls = 0;
    const env = setup({
      jev: (b) =>
        json(
          jevReply({ ...(recorded(b.questions) as S1Answers), instruction_like: n(calls++ ? 0.01 : 0.8) }),
        ),
    });
    const [inj] = screenInjection(await judgeColumns(env.s1, "ledger", [debit]));
    expect(inj && raisesSecurityItem(inj)).toBe(true);
  });

  it("an ordinary column is read once and keeps its samples", async () => {
    const env = setup();
    const js = await judgeColumns(env.s1, "ledger", [debit]);
    expect(env.bodies).toHaveLength(1);
    expect(screenInjection(js)).toEqual([]);
  });
});
