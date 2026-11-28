import { afterAll, describe, expect, it } from "vitest";
import { locate } from "@/engine/dataset/locate";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import { auditCalls, coverageOf } from "@/engine/tools/candidates";
import { runTool } from "@/engine/tools/registry";
import {
  INTEGRITY_TOOLS,
  RELATIONSHIP_TOOLS,
  STRUCTURE_TOOLS,
  type Hit,
  type ToolOutput,
} from "@/engine/tools/types";
import {
  DEFECTS,
  RELATIONSHIP_DEFECTS,
  STRUCTURE_DEFECTS,
  type Case,
  type Defect,
  type Plant,
} from "./generators";
import { csv, evenSpread, normal, rng } from "./generators/shared";
import { wideOrders } from "./generators/wide";
import { writeResult, type SuiteResult } from "./record";

/** T-6 (AC-6): per detector, 40 seeded files with planted defects and their clean twins. */
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const MIN_RECALL = 0.95;
const MIN_PRECISION = 0.9;
const TIMED_ROWS = 100_000;
const TIME_LIMIT_SECONDS = 30;
const cases: SuiteResult["cases"] = [];

function plantWhere(dataset: Dataset, plant: Plant): string {
  if ("where" in plant) return plant.where;
  if ("cell" in plant) return `${plant.sheet}!${plant.cell}`;
  const table = dataset.tables.find((t) => !plant.table || t.id === plant.table);
  if (!table) throw new Error(`no table ${plant.table}`);
  return locate(
    table,
    plant.row,
    table.columns.findIndex((c) => c.id === plant.column),
  );
}

/** CSV cases go through the app's parser; formula cases arrive as a dataset (a CSV carries no formulas). */
const load = async (c: Case): Promise<Dataset> =>
  "dataset" in c ? c.dataset : parseFile(c.bytes, c.fileName);

type HitsOf = (dataset: Dataset) => Hit[];

/** The §5.9.2 detectors are scored on the one call their generator names. */
const direct =
  (defect: Defect): HitsOf =>
  (dataset) =>
    runTool(dataset, defect.tool, defect.args).hits;

/** The A1 tools are scored on every call the audit plans for them, so a hit on any column or pair counts. */
const audited =
  (defect: Defect): HitsOf =>
  (dataset) =>
    auditCalls(dataset)
      .calls.filter((c) => c.tool === defect.tool)
      .flatMap((c) => runTool(dataset, c.tool, c.args).hits);

async function score(defect: Defect, hitsOf: HitsOf = direct(defect)) {
  let tp = 0;
  let planted = 0;
  let reported = 0;
  let cleanHits = 0;
  for (const seed of SEEDS) {
    const dirty = defect.make(seed, true);
    const clean = defect.make(seed, false);
    const [d, c] = await Promise.all([load(dirty), load(clean)]);
    const expected = new Set(dirty.plants.map((p) => plantWhere(d, p)));
    const found = new Set(hitsOf(d).map((h) => h.where));
    tp += [...found].filter((w) => expected.has(w)).length;
    planted += expected.size;
    reported += found.size;
    cleanHits += hitsOf(c).length;
  }
  return { recall: planted ? tp / planted : 1, precision: reported ? tp / reported : 1, cleanHits, planted };
}

/** Scores one defect, records the case for the results file and holds it to the bars. */
async function check(defect: Defect, hitsOf?: HitsOf): Promise<void> {
  const { tool } = defect;
  const s = await score(defect, hitsOf);
  const passed = s.recall >= MIN_RECALL && s.precision >= MIN_PRECISION && s.cleanHits === 0;
  cases.push({
    name: tool,
    passed,
    detail: `recall ${s.recall.toFixed(3)} · precision ${s.precision.toFixed(3)} · clean-twin hits ${s.cleanHits} · ${s.planted} planted`,
  });
  expect(s.recall, `${tool} recall`).toBeGreaterThanOrEqual(MIN_RECALL);
  expect(s.precision, `${tool} precision`).toBeGreaterThanOrEqual(MIN_PRECISION);
  expect(s.cleanHits, `${tool} hits on clean twins`).toBe(0);
}

const named = (defects: Defect[]) => defects.map((d) => [d.tool, d] as const);

describe("planted-defect detectors", () => {
  it("covers every integrity detector in the catalogue", () => {
    expect(DEFECTS.map((d) => d.tool).sort()).toEqual([...INTEGRITY_TOOLS].sort());
  });

  it.each(named(DEFECTS))("%s", async (_tool, defect) => {
    await check(defect);
  });
});

/** T-35 (AC-35) and T-36 (AC-36): the same bars for the A1 tools, on every call the audit plans. */
describe("structure defects (AC-35)", () => {
  it("covers the four structure defects", () => {
    expect(STRUCTURE_DEFECTS.map((d) => d.tool).sort()).toEqual([...STRUCTURE_TOOLS].sort());
  });

  it.each(named(STRUCTURE_DEFECTS))("%s", async (_tool, defect) => {
    await check(defect, audited(defect));
  });
});

describe("relationship defects (AC-36)", () => {
  it("covers the five relationship defects", () => {
    expect(RELATIONSHIP_DEFECTS.map((d) => d.tool).sort()).toEqual(
      RELATIONSHIP_TOOLS.filter((t) => t !== "arithmetic_identity").sort(),
    );
  });

  it.each(named(RELATIONSHIP_DEFECTS))("%s", async (_tool, defect) => {
    await check(defect, audited(defect));
  });
});

/** T-37 (AC-37): outliers on a skewed measure, a bounded scale and a two-value rating, through the parser. */
describe("shape-based outliers (AC-37)", () => {
  const r = rng(37);
  const pay = Array.from({ length: 800 }, () => Math.round(Math.exp(8 + 0.7 * normal(r))));
  const scale = evenSpread(r, 800, [11, 25], 0);
  const rows = pay.map((v, i) => [v, scale[i] ?? 11, (scale[i] ?? 11) >= 20 ? 4 : 3]);
  const headers = ["monthly_pay", "rise_pct", "rating"];
  const outliers = async (extra: number[][]) => {
    const dataset = await parseFile(csv(headers, [...rows, ...extra]), "pay.csv");
    const calls = auditCalls(dataset).calls.filter((c) => c.tool === "outliers");
    return new Map(calls.map((c) => [String(c.args.column), runTool(dataset, c.tool, c.args)]));
  };

  it("flags nothing, and does not run on the scale or the rating", async () => {
    const out = await outliers([]);
    const passed =
      out.get("monthly_pay")?.hits.length === 0 &&
      out.get("rise_pct")?.applicable === false &&
      out.get("rating")?.applicable === false;
    cases.push({
      name: "outliers: skewed, scale, rating",
      passed,
      detail: "none flagged; low-cardinality columns not run",
    });
    expect(out.get("monthly_pay")).toMatchObject({ applicable: true, hits: [] });
    expect(out.get("monthly_pay")?.measures.method).toBe("fences on log(x)");
    expect(out.get("rise_pct")?.reason).toBe("fewer than 20 distinct values");
    expect(out.get("rating")?.reason).toBe("fewer than 20 distinct values");
  });

  it("flags one planted value ten times the maximum", async () => {
    const out = await outliers([[Math.max(...pay) * 10, 15, 3]]);
    const rowsHit = out.get("monthly_pay")?.hits.map((h) => h.row);
    cases.push({
      name: "outliers: planted extreme",
      passed: rowsHit?.join() === "800",
      detail: "the planted row is the only hit",
    });
    expect(rowsHit).toEqual([800]);
  });
});

/** T-45 (AC-45): every code check on 100,000 rows × 60 columns within 30 seconds. */
describe("every code check on a large file (AC-45)", () => {
  it("finishes 100,000 rows × 60 columns within 30 seconds", () => {
    const dataset = wideOrders(TIMED_ROWS);
    expect(dataset.tables[0]?.columns).toHaveLength(60);
    const started = performance.now();
    const plan = auditCalls(dataset, { asOf: "2026-11-28" });
    const outputs = new Map<string, ToolOutput>(
      plan.calls.map((c) => [c.id, runTool(dataset, c.tool, c.args)]),
    );
    const seconds = (performance.now() - started) / 1000;
    const coverage = coverageOf(plan.calls, outputs, plan.notRun);
    const planned = plan.calls.length + plan.notRun.length;
    cases.push({
      name: "timing: 100,000 rows × 60 columns",
      passed: seconds <= TIME_LIMIT_SECONDS,
      detail: `${planned} checks in ${seconds.toFixed(1)} s · ${coverage.passed} passed · ${coverage.flagged} flagged · ${coverage.notRun.length} not run`,
    });
    expect(coverage.passed + coverage.flagged + coverage.notRun.length).toBe(planned);
    expect(
      outputs.get(plan.calls.find((c) => c.tool === "arithmetic_identity")?.id ?? "")?.measures,
    ).toMatchObject({ identities: 1, identity_1: "gross = net + tax" });
    expect(seconds).toBeLessThanOrEqual(TIME_LIMIT_SECONDS);
  });
});

const EXPECTED_CASES = DEFECTS.length + STRUCTURE_DEFECTS.length + RELATIONSHIP_DEFECTS.length + 3;

afterAll(() => {
  writeResult({
    suite: "detectors",
    passed: cases.length === EXPECTED_CASES && cases.every((c) => c.passed),
    summary: `${cases.filter((c) => c.passed).length}/${EXPECTED_CASES} cases: every detector at recall ≥ ${MIN_RECALL}, precision ≥ ${MIN_PRECISION}, silent on clean twins (${SEEDS.length} files each); shape-based outliers; every check on ${TIMED_ROWS.toLocaleString("en")} rows within ${TIME_LIMIT_SECONDS} s`,
    cases,
  });
});
