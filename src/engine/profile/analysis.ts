import { ID_NAME } from "../dataset/names";
import type { Cell, Table } from "../dataset/types";
import { median } from "../stats/basic";
import { skewness } from "../stats/shape";
import { rateBreakdowns, type RateGroup } from "../tools/outcome";
import { columnsOf, type ColumnRef } from "../tools/table";
import { codesOf, numbersOf, numericView, pairSpearman, shapeOf } from "../tools/views";
import { topValues } from "./column";

/**
 * The analysis block (spec §10.8, AC-43): a plain description of the file, built by code. An overview, one
 * line per column, the strongest relationships, and (once an outcome column is confirmed) the outcome rate
 * for every group of every category column. Masked and special-category columns are left out, and groups
 * under 5 rows are hidden. Rates and correlations are associations, never causes.
 */
export interface AnalysisColumn {
  id: string;
  type: string;
  distinct: number;
  min?: number;
  max?: number;
  median?: number;
  skewness?: number;
  top?: { value: string; share: number }[];
}

export interface Breakdown {
  by: string;
  /** Benjamini–Hochberg adjusted p-value; null when fewer than two groups have 30 rows to test. */
  q: number | null;
  /** Every group of at least 5 rows, in text order. */
  groups: RateGroup[];
}

export interface Analysis {
  overview: { rows: number; columns: number; byType: Record<string, number>; emptyCells: number };
  columns: AnalysisColumn[];
  /** The 10 strongest by |ρ|. */
  relationships: { a: string; b: string; rho: number }[];
  outcome?: { column: string; positiveShare: number; breakdowns: Breakdown[] };
}

export interface AnalysisOptions {
  /** The confirmed two-value outcome column. */
  outcome?: string;
  /** The outcome value whose rate is reported; the rarer value when omitted. */
  positive?: Exclude<Cell, null>;
}

const RELATIONSHIPS = 10;
const RELATED_COLUMNS = 60;
const TOP_VALUES = 5;
const GROUPS = { min: 2, max: 20 } as const;

const shown = (ref: ColumnRef) => !ref.column.masked && !ref.column.specialCategory;
const isKey = (ref: ColumnRef) => ID_NAME.test(ref.column.id);

function overview(t: Table): Analysis["overview"] {
  const byType: Record<string, number> = {};
  for (const c of t.columns) byType[c.physical] = (byType[c.physical] ?? 0) + 1;
  const emptyCells = t.values.reduce((n, values) => n + t.rows - shapeOf(values).present, 0);
  return { rows: t.rows, columns: t.columns.length, byType, emptyCells };
}

function numericSummary(values: readonly Cell[]): Partial<AnalysisColumn> {
  const xs = numbersOf(values);
  if (xs.length === 0) return {};
  const skew = skewness(xs);
  const { min, max } = numericView(values);
  return {
    min,
    max,
    median: median(xs),
    ...(Number.isFinite(skew) ? { skewness: skew } : {}),
  };
}

function columnSummary(ref: ColumnRef): AnalysisColumn {
  const { distinct, present } = shapeOf(ref.values);
  const base = { id: ref.column.id, type: ref.column.physical, distinct };
  if (ref.column.physical === "number") return { ...base, ...numericSummary(ref.values) };
  const top = topValues(
    ref.values.filter((v) => v !== null),
    TOP_VALUES,
  );
  return { ...base, top: top.map((t) => ({ value: String(t.value), share: t.count / present })) };
}

function relationships(refs: readonly ColumnRef[]): Analysis["relationships"] {
  const measures = refs
    .filter((ref) => ref.column.physical === "number" && !isKey(ref) && shapeOf(ref.values).distinct > 1)
    .slice(0, RELATED_COLUMNS);
  const pairs = measures.flatMap((a, i) =>
    measures.slice(i + 1).map((b) => ({
      a: a.column.id,
      b: b.column.id,
      rho: pairSpearman(a.values, b.values).rho,
    })),
  );
  return pairs
    .filter((p) => Number.isFinite(p.rho))
    .sort((x, y) => Math.abs(y.rho) - Math.abs(x.rho) || (`${x.a}~${x.b}` < `${y.a}~${y.b}` ? -1 : 1))
    .slice(0, RELATIONSHIPS);
}

/** The two outcome values with their counts, rarer first (ties broken by text order). */
function outcomeSides(values: readonly Cell[]): { value: Exclude<Cell, null>; n: number }[] {
  const { codes, labels } = codesOf(values);
  const counts = labels.map(() => 0);
  for (const code of codes) if (code >= 0) counts[code] = (counts[code] ?? 0) + 1;
  return labels
    .flatMap((value, code) => (value === null ? [] : [{ value, n: counts[code] ?? 0 }]))
    .sort((x, y) => x.n - y.n || (String(x.value) < String(y.value) ? -1 : 1));
}

function outcomeBlock(t: Table, refs: readonly ColumnRef[], options: AnalysisOptions): Analysis["outcome"] {
  const ref = refs.find((r) => r.column.id === options.outcome);
  const sides = ref ? outcomeSides(ref.values) : [];
  const [rarer] = sides;
  if (!ref || !rarer || sides.length !== 2) return undefined;
  const positive = options.positive ?? rarer.value;
  const total = sides.reduce((n, s) => n + s.n, 0);
  const columns = refs
    .filter((r) => r.index !== ref.index && !isKey(r))
    .filter((r) => shapeOf(r.values).distinct >= GROUPS.min && shapeOf(r.values).distinct <= GROUPS.max)
    .map((r) => r.column.id);
  const breakdowns = rateBreakdowns(t, { outcome: ref.column.id, positive, columns });
  return {
    column: ref.column.id,
    positiveShare: (sides.find((s) => s.value === positive)?.n ?? 0) / total,
    // A column whose every group is under 5 rows has nothing left to show.
    breakdowns: breakdowns
      .filter((b) => b.groups.length > 0)
      .map((b) => ({ by: b.by, q: b.q, groups: b.groups })),
  };
}

export function buildAnalysis(t: Table, options: AnalysisOptions = {}): Analysis {
  const refs = columnsOf(t).filter(shown);
  const outcome = options.outcome ? outcomeBlock(t, refs, options) : undefined;
  return {
    overview: overview(t),
    columns: refs.map(columnSummary),
    relationships: relationships(refs),
    ...(outcome ? { outcome } : {}),
  };
}
