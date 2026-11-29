import type { CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import type { DroppedCube } from "@/engine/cube/design-loop";
import { rowMeaning } from "@/engine/cube/pick";
import type { CubeView } from "@/engine/cube/view";
import { display } from "@/engine/grounding/grounding";
import type { AuditResult } from "@/server/workflows/audit";

/**
 * The Data Analysis tab's cube cards (spec §5.6): one card per cube of the file's set, with what one row is, its
 * groupings, measures, ratios and a sample of cells, plus the designs code dropped and why. Results stored before
 * cube sets show their one cube (and HR's headcount cube) the same way.
 */
export type MeasureTone = "code" | "warn" | "model";
const ADDITIVITY_TONE: Record<string, MeasureTone> = {
  additive: "code",
  semi_additive: "warn",
  non_additive: "model",
};
const DESIGN_LABEL = { 1: null, 2: "Redone by Sonnet", code: "Made by code" } as const;

export interface CubeCard {
  key: string;
  title: string;
  name: string;
  factType: string;
  rowMeans: string;
  groupings: string[];
  /** The date dimensions with their calendar level: code adds the coarser levels above the architect's. */
  time: string[];
  measures: { label: string; tone: MeasureTone }[];
  ratios: string[];
  privacy: number | null;
  badge: string | null;
  sample: { by: string[]; columns: string[]; rows: Record<string, string>[] };
  cellCount: number | null;
}

const value = (v: number | null | undefined, hidden: boolean, k: number) =>
  hidden ? `hidden (< ${k})` : typeof v === "number" ? display(v) : "—";

function sampleOf(def: CubeDefinition, cells: CubeCell[]): CubeCard["sample"] {
  const by = cells[0]?.set ?? [];
  const values = [...def.measures.map((m) => m.name), ...def.metrics.map((m) => m.name)];
  const k = def.privacy?.minGroupSize ?? 5;
  const rows = cells.map((c) => ({
    ...c.key,
    ...Object.fromEntries(
      values.map((name) => [name, value(c.measures[name] ?? c.metrics[name], Boolean(c.suppressed), k)]),
    ),
  }));
  return { by, columns: [...by, ...values], rows };
}

export function cubeCard(view: CubeView, index: number): CubeCard {
  const def = view.definition;
  const name = def.name ?? def.table;
  return {
    key: `${index}-${name}`,
    title: def.subject ?? name,
    name,
    factType: def.factType.replace(/_/g, " "),
    rowMeans: rowMeaning(def),
    groupings: def.groupingSets.map((s) => (s.length ? s.join(" × ") : "total")),
    time: def.dimensions.flatMap((d) => (d.timeGrain ? [`${d.name} (${d.timeGrain})`] : [])),
    measures: def.measures.map((m) => ({
      label: `${m.agg.replace("_", " ")}(${m.name})`,
      tone: ADDITIVITY_TONE[m.additivity] ?? "code",
    })),
    ratios: def.metrics.map((m) => `${m.name} = ${m.formula}`),
    privacy: def.privacy?.minGroupSize ?? null,
    badge: view.design ? DESIGN_LABEL[view.design] : null,
    sample: sampleOf(def, view.sample),
    cellCount: view.cellCount ?? null,
  };
}

/** The views of a result stored before cube sets: its one cube and HR's derived headcount cube. */
function legacyViews(cube: AuditResult["cube"]): CubeView[] {
  const views: CubeView[] = cube.definition ? [{ definition: cube.definition, sample: cube.sample }] : [];
  const derived = cube.derived;
  return derived?.definition ? [...views, { definition: derived.definition, sample: derived.sample }] : views;
}

function legacyDropped(cube: AuditResult["cube"]): DroppedCube[] {
  return cube.status === "failed" ? [{ name: "cube", subject: null, reason: cube.reason ?? "rejected" }] : [];
}

export function cubeCards(audit: Pick<AuditResult, "cube" | "cubes">): {
  cards: CubeCard[];
  dropped: DroppedCube[];
} {
  const views = audit.cubes?.built ?? legacyViews(audit.cube);
  return {
    cards: views.map(cubeCard),
    dropped: audit.cubes?.dropped ?? legacyDropped(audit.cube),
  };
}
