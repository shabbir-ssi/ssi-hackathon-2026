import { describe, expect, it } from "vitest";
import { table } from "@/engine/cube/fixtures";
import type { Cell, Dataset } from "@/engine/dataset/types";
import { auditCalls } from "@/engine/tools/candidates";
import { fill, random } from "@/engine/tools/fixtures";
import { WITHHELD } from "@/engine/verify/notes";
import { auditReplies, dataBlock, PAYABLES_CUBE, REPORT_REPLY } from "../../../evals/harness/audit-replies";
import {
  auditRecorded,
  loadSnapshot,
  SNAPSHOT_CUBE,
  snapshotAnalyst,
  snapshotScript,
} from "../../../evals/harness/hr-snapshot-audit";
import type { Turn } from "../../../evals/harness/recorded";

/**
 * The audit pipeline on recorded agents, without a database: coverage (T-38), roles and AI text (T-39, AC-41,
 * AC-42) and the staged parallel flow (T-48). The stored run is tested in audit.test.ts.
 */

/** A 120-column file: one id, then two numeric columns for every category column. */
function wideDataset(): Dataset {
  const next = random(7);
  const kinds = fill(119, (i) => (i % 3 === 2 ? "g" : "m"));
  const headers = ["row_id", ...kinds.map((kind, i) => `${kind}_${i + 2}`)];
  const colours = ["red", "green", "blue", "grey"];
  const rows = fill(200, (r): Cell[] => [
    r + 1,
    ...kinds.map((kind) =>
      kind === "g" ? (colours[Math.floor(next() * 4)] ?? "red") : Math.round(next() * 10_000) / 100,
    ),
  ]);
  return { sha256: "wide", format: "csv", tables: [table("wide", headers, rows)] };
}

const WIDE_CUBE = {
  ...PAYABLES_CUBE,
  table: "wide",
  grain: "row_id",
  factType: "entity" as const,
  dimensions: [{ name: "g_4", column: "g_4" }],
  measures: [{ name: "total", column: "m_2", agg: "sum" as const, additivity: "additive" as const }],
  groupingSets: [[], ["g_4"]],
};

describe("coverage (T-38, AC-38)", () => {
  it("ends every planned call of a 120-column file as passed, flagged or not run with a reason", async () => {
    const dataset = wideDataset();
    const { result } = await auditRecorded(dataset, auditReplies({ pack: "generic", cube: WIDE_CUBE }));
    const planned = auditCalls(dataset, { asOf: "2026-11-28" });
    const { coverage, plan } = result;
    if (!coverage) throw new Error("no coverage block");
    expect(dataset.tables[0]?.columns).toHaveLength(120);

    // Every call code planned is counted under its tool (a pack check that repeats one runs once).
    const byTool = plan.byTool ?? [];
    const total = (key: "planned" | "flagged" | "notRun") => byTool.reduce((n, t) => n + t[key], 0);
    expect(total("planned")).toBeGreaterThanOrEqual(planned.calls.length);
    const count = (calls: { tool: string }[], tool: string) => calls.filter((c) => c.tool === tool).length;
    for (const tool of new Set(planned.calls.map((c) => c.tool)))
      expect(byTool.find((t) => t.tool === tool)?.planned ?? 0, tool).toBeGreaterThanOrEqual(
        count(planned.calls, tool),
      );
    // Only the calls worth a row are stored one by one: the thousands that passed are counted, not listed.
    expect(total("planned")).toBeGreaterThan(2000);
    expect(plan.calls.length).toBeLessThan(200);
    expect(plan.calls.filter((c) => c.hits > 0)).toHaveLength(total("flagged"));
    expect(plan.calls.filter((c) => c.hits === 0).length).toBeGreaterThanOrEqual(total("notRun"));
    expect(plan.calls.every((c) => c.mandatory)).toBe(true);
    expect(JSON.stringify(plan).length).toBeLessThan(40_000);

    // Passed + flagged + not run = everything planned: the calls, plus what could not be planned at all
    // (columns over the pair limit, the three outcome checks with no outcome, pack items with no column).
    const unplanned = planned.notRun.length + 3 + result.notRun.length;
    expect(coverage.passed + coverage.flagged + coverage.notRun.length).toBe(total("planned") + unplanned);
    expect(coverage.flagged).toBe(total("flagged"));
    expect(coverage.notRun.every((n) => n.title.length > 0 && n.reason.length > 0)).toBe(true);

    // Nothing is cut by column position: the last column gets its per-column checks.
    const titles = new Set(planned.calls.map((c) => c.title));
    for (const title of ["Validity of m_120", "Single value in m_120", "Outliers in m_120"])
      expect(titles.has(title), title).toBe(true);
    // Pair checks stop at 60 columns, and the other 60 are listed, not dropped.
    expect(coverage.notRun.filter((n) => /over the 60-column limit/.test(n.reason))).toHaveLength(60);
  });
});

describe("roles and AI text in the audit (T-39, AC-39; AC-41)", () => {
  it("ticks a role that fits; shows one that does not, unticked, and lists the checks that need it", async () => {
    const { dataset, expected } = await loadSnapshot();
    const roles = [
      { role: "outcome", column: "study_field", reason: "It may record what happened." },
      { role: "protected", column: "sex", reason: "A personal attribute." },
    ];
    const analyst = { ...snapshotAnalyst(expected), roles };
    const { result } = await auditRecorded(dataset, auditReplies(snapshotScript(expected, { analyst })));
    expect(result.roles).toEqual([
      { ...roles[0], verified: false, why: "an outcome needs exactly two distinct values" },
      { ...roles[1], verified: true },
    ]);
    const waiting = result.coverage?.notRun.filter((n) => n.reason === "needs a confirmed outcome column");
    expect(waiting?.map((n) => n.title)).toEqual([
      "Balance of the outcome",
      "Outcome rate by group",
      "Columns that give the outcome away",
    ]);
    expect(result.plan.byTool?.some((t) => t.tool === "class_balance")).toBe(false);
    expect(result.analysis?.outcome).toBeUndefined();

    const ticked = await auditRecorded(dataset, auditReplies(snapshotScript(expected)));
    expect(ticked.result.roles?.[0]).toMatchObject({ role: "outcome", column: "left_firm", verified: true });
    const tools = new Set(ticked.result.plan.byTool?.map((t) => t.tool));
    for (const tool of ["class_balance", "group_rates", "target_leakage"]) expect(tools.has(tool)).toBe(true);
    expect(ticked.result.analysis?.outcome?.column).toBe("left_firm");
  });

  it("asks once for a restatement, then withholds a text that still states a number", async () => {
    const { dataset, expected } = await loadSnapshot();
    const analyst = {
      reasons: ["There are 34 columns about staff."],
      findings: [{ statement: "About 37 people look too young.", call: null }],
      notes: [{ text: "Roughly 40 percent of people left." }],
    };
    const restated = {
      texts: [
        { id: "d0", text: "The columns describe staff." },
        { id: "a1", text: "About 37 people look too young." },
        { id: "n0", text: "Many people left." },
      ],
    };
    const script = snapshotScript(expected, { analyst, extra: { "Restate each sentence": restated } });
    const { result, turns } = await auditRecorded(dataset, auditReplies(script));
    expect(turns.filter((t) => t.system.includes("Restate each sentence"))).toHaveLength(1);
    expect(result.domainVerdict?.reasons).toEqual(["The columns describe staff."]);
    expect(result.notes).toEqual([{ text: "Many people left.", by: "AI analyst", mark: "not_checkable" }]);
    const ai = result.findings.filter((f) => f.origin === "ai");
    expect(ai).toEqual([expect.objectContaining({ id: "a1", mark: "withheld", claim: WITHHELD })]);
    expect(ai[0]?.severity).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/37 people|40 percent|columns about staff/);
  });
});

describe("AI prose around code's findings (AC-42, report grounding)", () => {
  it("withholds an interpretation or a report that keeps an untraced number; the findings still show", async () => {
    const { dataset, expected } = await loadSnapshot();
    const extra = {
      "Explain the verified findings": (turn: Turn) => ({
        interpretations: (dataBlock(turn.prompt, "findings") as { id: string }[]).map(({ id }) => ({
          id,
          meaning: "This touches about 12% of the file.",
          fix: null,
          relatedTo: [],
        })),
      }),
      "Restate each sentence": { texts: [] },
      "Write the audit report": { ...REPORT_REPLY, analysis: "There are 99 unusual rows." },
    };
    const { result, turns } = await auditRecorded(dataset, auditReplies(snapshotScript(expected, { extra })));
    const ticked = result.findings.filter((f) => f.mark === "verified");
    expect(ticked.length).toBeGreaterThan(10);
    for (const f of ticked) {
      expect(f, f.id).toMatchObject({ status: "proven", meaning: WITHHELD });
      expect(f.claim, f.id).not.toBe(WITHHELD);
    }
    // One restatement request for the specialists' texts; two report drafts, then the report is withheld.
    expect(turns.filter((t) => t.system.includes("Restate each sentence"))).toHaveLength(1);
    expect(turns.filter((t) => t.system.includes("Write the audit report"))).toHaveLength(2);
    expect(result.report).toMatchObject({ ok: false, headline: "Report withheld", untraced: ["99"] });
    expect(result.report.analysis).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/12% of the file|99 unusual/);
  });
});

const DELAYS: [task: string, agent: string, ms: number][] = [
  ["For every column listed", "typer", 60],
  ["Decide which business domain", "classifier", 60],
  ["Design a data cube", "architect", 150],
  ["Read the file as a senior data analyst", "analyst", 250],
  ["Explain the verified findings", "specialist", 120],
  ["Act as a sceptical senior auditor", "skeptic", 120],
  ["Write the audit report", "reporter", 100],
];

describe("staged parallel flow (T-48, AC-48)", () => {
  it("starts stage 3 together, the interpreters with the Skeptic, and never runs more than 4 model calls", async () => {
    const { dataset, expected } = await loadSnapshot();
    const replies = auditReplies(snapshotScript(expected, { pack: "hr" }));
    const spans: { agent: string; start: number; end: number }[] = [];
    const events: { type: string; at: number }[] = [];
    let active = 0;
    let most = 0;
    const delayed = async (turn: Turn) => {
      const [, agent = "?", ms = 0] = DELAYS.find(([task]) => turn.system.includes(task)) ?? [];
      const span = { agent, start: performance.now(), end: 0 };
      spans.push(span);
      active += 1;
      most = Math.max(most, active);
      await new Promise((resolve) => setTimeout(resolve, ms));
      active -= 1;
      span.end = performance.now();
      return replies(turn);
    };
    const began = performance.now();
    const { result } = await auditRecorded(dataset, delayed, {
      emit: async (type) => void events.push({ type, at: performance.now() }),
    });
    const elapsed = performance.now() - began;
    const at = (type: string) => events.find((e) => e.type === type)?.at ?? Number.NaN;
    const of = (agent: string) => spans.filter((s) => s.agent === agent);
    const together = (group: { start: number; end: number }[]) =>
      Math.max(...group.map((s) => s.start)) < Math.min(...group.map((s) => s.end));

    // Stage 3: every code check, the AI analyst and the cube design all start before any of them finishes.
    const checks = { start: at("run.step.started"), end: at("audit.planned") };
    const stage3 = [checks, ...of("analyst"), ...of("architect")];
    expect(stage3).toHaveLength(3);
    expect(together(stage3)).toBe(true);
    expect(at("cube.built")).toBeGreaterThan(checks.start);
    // Stage 5: the interpreters and the Skeptic start together.
    const stage5 = [...of("specialist"), ...of("skeptic")];
    expect(of("specialist").length).toBeGreaterThanOrEqual(2);
    expect(together(stage5)).toBe(true);
    // The gateway limit holds, and the work really overlapped: faster than its calls laid end to end.
    expect(most).toBeGreaterThanOrEqual(3);
    expect(most).toBeLessThanOrEqual(4);
    const endToEnd = spans.reduce((n, s) => n + (s.end - s.start), 0);
    expect(elapsed).toBeLessThan(endToEnd);
    expect(elapsed).toBeLessThan(60_000);
    expect(result.profile.tables[0]).toMatchObject({ rows: 1500, columns: 34 });
    expect(SNAPSHOT_CUBE.table).toBe(result.cube.definition?.table);
  });
});
