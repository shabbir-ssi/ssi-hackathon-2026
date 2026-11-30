import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { NotFoundError } from "@/lib/errors";
import type { CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import { cubeView } from "@/engine/cube/view";
import type { ResultData, StepRow } from "@/components/result/types";
import type { AuditResult } from "../workflows/audit";
import { loadEvalSuites } from "./evals";

/**
 * Pre-run samples (spec §5.3 "Samples"): each `samples/<id>/result.json` holds the committed dataset, its
 * cubes and the audit produced by a real run. Opening a sample reads only this file (no model, no
 * database, AC-17).
 */
export const SAMPLE_IDS = ["gl-journal", "sales-orders", "hr-kestrel"] as const;
export type SampleId = (typeof SAMPLE_IDS)[number];

export interface Sample {
  id: SampleId;
  title: string;
  description: string;
  source: { fileName: string; licence: string };
  ranAt: string;
  datasetGz: string;
  audit: AuditResult;
  cubes: { definition: CubeDefinition; cells: CubeCell[] }[];
  steps: StepRow[];
  costUsd: number;
  elapsedMs: number;
}

export const SAMPLES_DIR = join(process.cwd(), "samples");

/** The sample's committed file, or null when it has not been built yet (cached; never throws). */
async function readSample(id: SampleId, dir: string): Promise<Sample | null> {
  "use cache";
  try {
    return JSON.parse(await readFile(join(dir, id, "result.json"), "utf8")) as Sample;
  } catch {
    return null;
  }
}

export async function loadSample(id: SampleId, dir = SAMPLES_DIR): Promise<Sample> {
  const sample = await readSample(id, dir);
  if (!sample) throw new NotFoundError(`sample ${id}`);
  return sample;
}

/** Every sample that has been built, for the home page (missing ones are simply not shown). */
export async function availableSamples(dir = SAMPLES_DIR): Promise<Sample[]> {
  const loaded = await Promise.all(SAMPLE_IDS.map((id) => readSample(id, dir)));
  return loaded.filter((s): s is Sample => s !== null);
}

/**
 * A sample built before cube sets keeps its cubes (with all their cells) beside the audit: the result screen shows
 * each of them as a card of the set, the same as a newer result's `cubes`.
 */
export function withCubeSet(audit: AuditResult, cubes: Sample["cubes"]): AuditResult {
  if (audit.cubes || cubes.length === 0) return audit;
  return { ...audit, cubes: { built: cubes.map((c) => cubeView(c)), dropped: [] } };
}

/** The result screen's data for a sample: read from its file only, no model and no database (AC-17). */
export async function sampleResult(id: SampleId): Promise<ResultData> {
  const [sample, evals] = await Promise.all([loadSample(id), loadEvalSuites()]);
  return {
    source: { kind: "sample", sampleId: id, title: sample.title },
    status: "done",
    audit: withCubeSet(sample.audit, sample.cubes),
    steps: sample.steps,
    costUsd: sample.costUsd,
    elapsedMs: sample.elapsedMs,
    cubes: sample.cubes.map((c) => ({ id: null, table: c.definition.table })),
    budget: null,
    evals: evals.map((e) => ({ suite: e.suite, passed: e.passed, summary: e.summary })),
  };
}

export const isSampleId = (id: string): id is SampleId => (SAMPLE_IDS as readonly string[]).includes(id);
