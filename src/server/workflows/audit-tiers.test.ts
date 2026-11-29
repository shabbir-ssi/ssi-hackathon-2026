import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import {
  auditReplies,
  cubeSet,
  dataBlock,
  REPORT_REPLY,
  SALES_CUBE,
} from "../../../evals/harness/audit-replies";
import { auditRecorded } from "../../../evals/harness/hr-snapshot-audit";
import { recordedModels, type Turn } from "../../../evals/harness/recorded";
import { TYPED_JUDGE_TASK } from "../../../evals/harness/typed-judge";
import type { SkepticInput } from "../agents/skeptic";
import { effortOf, ROLE_CONFIG } from "../ai/models";
import { createCaller } from "../ai/provider";
import { CAPS, RunBudget } from "../budget/run-budget";
import { confirmedVerdicts, reordered } from "./audit-skeptic";

/** Step 8, Claude tiers: effort per role, Haiku-first cube and report with one Sonnet redo, Skeptic votes. */
async function ordersFile(): Promise<Dataset> {
  const path = join(process.cwd(), "samples", "sources", "sales-orders.csv");
  return parseFile(new Uint8Array(readFileSync(path)), "sales-orders.csv");
}

const of = (turns: Turn[], task: string) => turns.filter((t) => t.system.includes(task));
const CUBE = "Design a data cube";
const REPORT = "Write the audit report";

describe("effort per role (spec §5.2)", () => {
  it("runs classification and routing at low, Haiku's other roles at medium and Sonnet at high", () => {
    for (const role of ["typed_judge", "question_guard", "plan_key", "answer_writer"] as const)
      expect(ROLE_CONFIG[role].effort, role).toBe("low");
    for (const role of ["cube_architect", "specialist", "skeptic", "reporter", "sql_key"] as const)
      expect(ROLE_CONFIG[role], role).toMatchObject({ tier: "fast", effort: "medium" });
    for (const role of ["ai_analyst", "arbiter"] as const)
      expect(ROLE_CONFIG[role], role).toMatchObject({ tier: "strong", effort: "high" });
    expect(effortOf("cube_architect", "strong")).toBe("high");
  });

  it("sends each call's effort as reasoning effort", async () => {
    const { turns } = await auditRecorded(
      await ordersFile(),
      auditReplies({ pack: "sales-orders", cube: SALES_CUBE }),
    );
    expect(of(turns, TYPED_JUDGE_TASK).every((t) => t.effort === "low")).toBe(true);
    expect(of(turns, "Read the file as a senior data analyst")[0]).toMatchObject({
      tier: "strong",
      effort: "high",
    });
    expect(of(turns, CUBE)[0]).toMatchObject({ tier: "fast", effort: "medium" });
  });
});

describe("Haiku first, one Sonnet redo (T-17, T-31)", () => {
  const badCube = { ...SALES_CUBE, grain: "customer" };

  it("redoes a rejected cube design once on Sonnet with code's reasons (T-17)", async () => {
    let designs = 0;
    const replies = auditReplies({
      pack: "sales-orders",
      cube: SALES_CUBE,
      extra: { [CUBE]: () => cubeSet(designs++ === 0 ? badCube : SALES_CUBE) },
    });
    const { result, turns } = await auditRecorded(await ordersFile(), replies);
    const [first, second] = of(turns, CUBE);
    expect(first).toMatchObject({ tier: "fast", effort: "medium" });
    expect(second).toMatchObject({ tier: "strong", effort: "high" });
    expect(second?.prompt).toMatch(/grain/);
    expect(result.cube.status).toBe("built");
  });

  it("sends only the rejected cube of a set to the Sonnet redo; the others stand (T-17)", async () => {
    const one = (name: string, column: string) => ({
      ...SALES_CUBE,
      name,
      dimensions: [{ name: column, column }],
      groupingSets: [[], [column]],
    });
    let designs = 0;
    const replies = auditReplies({
      pack: "sales-orders",
      cube: SALES_CUBE,
      extra: {
        [CUBE]: () =>
          designs++ === 0
            ? cubeSet(one("by_product", "product"), { ...one("by_customer", "customer"), grain: "customer" })
            : cubeSet(one("by_customer", "customer")),
      },
    });
    const { result, turns } = await auditRecorded(await ordersFile(), replies);
    const redo = dataBlock(of(turns, CUBE)[1]?.prompt ?? "", "redo") as { name: string }[];
    expect(redo.map((r) => r.name)).toEqual(["by_customer"]);
    expect(result.cubes?.built.slice(0, 2).map((c) => [c.definition.name, c.design])).toEqual([
      ["by_product", 1],
      ["by_customer", 2],
    ]);
    expect(result.cubes?.dropped).toEqual([]);
  });

  it("completes without a cube after two rejected designs, with the reason (T-17)", async () => {
    const replies = auditReplies({ pack: "sales-orders", cube: badCube });
    const { result, turns } = await auditRecorded(await ordersFile(), replies);
    expect(of(turns, CUBE)).toHaveLength(2);
    expect(result.cube).toMatchObject({ status: "failed" });
    expect(result.cube.reason).toMatch(
      /no cube passed code.s checks: cube_1: grain \(customer\) is not unique/,
    );
    expect(result.cubes?.dropped).toEqual([expect.objectContaining({ name: "cube_1" })]);
    expect(result.report.ok).toBe(true);
  });

  it("rewrites an ungrounded report once on Sonnet, then shows a summary written by code (T-31)", async () => {
    const bad = { ...REPORT_REPLY, summary: "There are 99 unusual rows." };
    const once = await auditRecorded(
      await ordersFile(),
      auditReplies({
        pack: "sales-orders",
        cube: SALES_CUBE,
        extra: {
          [REPORT]: (() => {
            let n = 0;
            return () => (n++ === 0 ? bad : REPORT_REPLY);
          })(),
        },
      }),
    );
    expect(of(once.turns, REPORT).map((t) => t.tier)).toEqual(["fast", "strong"]);
    expect(once.result.report).toMatchObject({ ok: true });
    expect(once.result.report.byCode).toBeUndefined();

    const twice = await auditRecorded(
      await ordersFile(),
      auditReplies({ pack: "sales-orders", cube: SALES_CUBE, extra: { [REPORT]: bad } }),
    );
    expect(twice.result.report).toMatchObject({ ok: false, byCode: true });
    expect(twice.result.report.summary).toMatch(/^The AI's written summary did not pass code's checks twice/);
    expect(twice.result.report.summary).toMatch(
      /Code ran \d+ checks: \d+ passed, \d+ flagged and \d+ could not run\./,
    );
  });
});

describe("the Skeptic's confirm votes (T-30)", () => {
  const input: SkepticInput = {
    card: "card",
    columns: [],
    findings: ["critical", "high", "medium"].map((severity, i) => ({
      id: `f${i + 1}`,
      tool: "duplicate_rows",
      title: `Finding ${i + 1}`,
      claim: "claim",
      severity,
      hits: 1,
      where: [],
      measures: {},
    })),
  };
  const verdict = (id: string, v: "keep" | "downgrade" | "reject") => ({
    id,
    verdict: v,
    severity: v === "downgrade" ? "low" : null,
    reason: `${v} it`,
  });
  const order = (turn: Turn) =>
    (
      JSON.parse(turn.prompt.slice(turn.prompt.indexOf("[{"), turn.prompt.indexOf("}]") + 2)) as {
        id: string;
      }[]
    ).map((f) => f.id);

  async function run(replies: ((turn: Turn) => unknown)[]) {
    let n = 0;
    const models = recordedModels((turn) => replies[Math.min(n++, replies.length - 1)]?.(turn));
    const call = createCaller({ models, budget: new RunBudget(CAPS.audit) });
    const verdicts = await confirmedVerdicts(
      { call, emit: async () => undefined, asOf: "2026-11-28" },
      input,
    );
    return { verdicts, turns: models.turns };
  }

  it("lets one verdict stand when it neither rejects nor lowers a High or Critical finding", async () => {
    const { verdicts, turns } = await run([
      () => ({ verdicts: [verdict("f1", "keep"), verdict("f3", "reject")] }),
    ]);
    expect(turns).toHaveLength(1);
    expect(verdicts.map((v) => v.verdict)).toEqual(["keep", "reject"]);
  });

  it("asks two more Haiku votes in other orders, and keeps the verdict when all three agree", async () => {
    const all = () => ({ verdicts: [verdict("f1", "reject"), verdict("f2", "keep")] });
    const { verdicts, turns } = await run([all, all, all]);
    expect(turns).toHaveLength(3);
    expect(turns.every((t) => t.tier === "fast")).toBe(true);
    expect(new Set(turns.map((t) => order(t).join(","))).size).toBe(3);
    expect(verdicts.find((v) => v.id === "f1")?.verdict).toBe("reject");
  });

  it("lets Sonnet at high effort decide a finding the three votes do not all agree on", async () => {
    const first = () => ({ verdicts: [verdict("f1", "reject"), verdict("f2", "downgrade")] });
    const split = () => ({ verdicts: [verdict("f1", "keep"), verdict("f2", "downgrade")] });
    const sonnet = () => ({ verdicts: [verdict("f1", "keep")] });
    const { verdicts, turns } = await run([first, first, split, sonnet]);
    expect(turns).toHaveLength(4);
    expect(turns[3]).toMatchObject({ tier: "strong", effort: "high" });
    expect(order(turns[3] as Turn)).toEqual(["f1"]);
    expect(verdicts.find((v) => v.id === "f1")).toMatchObject({
      verdict: "keep",
      reason: "Sonnet decided: keep it",
    });
    expect(verdicts.find((v) => v.id === "f2")?.verdict).toBe("downgrade");
  });

  it("orders the votes differently from the first ask", () => {
    const ids = (v: number) => reordered(input, v).findings.map((f) => f.id);
    expect(ids(1)).toEqual(["f3", "f2", "f1"]);
    expect(ids(2)).toEqual(["f2", "f3", "f1"]);
  });
});
