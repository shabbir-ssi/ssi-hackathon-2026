import { afterAll, describe, expect, it } from "vitest";
import { locate } from "@/engine/dataset/locate";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import { runTool } from "@/engine/tools/registry";
import { INTEGRITY_TOOLS } from "@/engine/tools/types";
import { DEFECTS, type Case, type Plant } from "./generators";
import { writeResult, type SuiteResult } from "./record";

/** T-6 (AC-6): per detector, 40 seeded files with planted defects and their clean twins. */
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const MIN_RECALL = 0.95;
const MIN_PRECISION = 0.9;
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

async function score(defect: (typeof DEFECTS)[number]) {
  let tp = 0;
  let planted = 0;
  let reported = 0;
  let cleanHits = 0;
  for (const seed of SEEDS) {
    const dirty = defect.make(seed, true);
    const clean = defect.make(seed, false);
    const [d, c] = await Promise.all([load(dirty), load(clean)]);
    const expected = new Set(dirty.plants.map((p) => plantWhere(d, p)));
    const found = new Set(runTool(d, defect.tool, defect.args).hits.map((h) => h.where));
    tp += [...found].filter((w) => expected.has(w)).length;
    planted += expected.size;
    reported += found.size;
    cleanHits += runTool(c, defect.tool, defect.args).hits.length;
  }
  return { recall: planted ? tp / planted : 1, precision: reported ? tp / reported : 1, cleanHits, planted };
}

describe("planted-defect detectors", () => {
  it("covers every integrity detector in the catalogue", () => {
    expect(DEFECTS.map((d) => d.tool).sort()).toEqual([...INTEGRITY_TOOLS].sort());
  });

  it.each(DEFECTS.map((d) => [d.tool, d] as const))("%s", async (tool, defect) => {
    const s = await score(defect);
    const passed = s.recall >= MIN_RECALL && s.precision >= MIN_PRECISION && s.cleanHits === 0;
    cases.push({
      name: tool,
      passed,
      detail: `recall ${s.recall.toFixed(3)} · precision ${s.precision.toFixed(3)} · clean-twin hits ${s.cleanHits} · ${s.planted} planted`,
    });
    expect(s.recall, `${tool} recall`).toBeGreaterThanOrEqual(MIN_RECALL);
    expect(s.precision, `${tool} precision`).toBeGreaterThanOrEqual(MIN_PRECISION);
    expect(s.cleanHits, `${tool} hits on clean twins`).toBe(0);
  });
});

afterAll(() => {
  writeResult({
    suite: "detectors",
    passed: cases.length === DEFECTS.length && cases.every((c) => c.passed),
    summary: `${cases.filter((c) => c.passed).length}/${DEFECTS.length} detectors at recall ≥ ${MIN_RECALL}, precision ≥ ${MIN_PRECISION}, silent on clean twins (${SEEDS.length} files each)`,
    cases,
  });
});
