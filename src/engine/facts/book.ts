import type { Cell, Table } from "../dataset/types";
import { rateBreakdowns } from "../tools/outcome";
import { findColumn } from "../tools/table";
import { shapeOf } from "../tools/views";
import {
  categoryFacts,
  fact,
  fileFacts,
  isAdditive,
  label,
  measureFacts,
  pct,
  pickColumns,
  round,
  type Columns,
  type Pick,
} from "./columns";
import { concentrationFacts, groupMeanFacts, relationshipFacts } from "./concentration";
import { rowOrderFacts, trendFacts } from "./trends";
import type { Fact } from "./types";

/**
 * Builds the fact book for one table (owner, 2026-11-29). Framework-free and deterministic: the same file
 * always gives the same facts. Masked, special-category and withheld columns are never read; under privacy
 * (HR) a group of fewer than 5 rows is never named.
 */
export interface FactBookInput {
  table: Table;
  /** The pack's computed metrics; only single numbers become facts. */
  metrics?: readonly { id: string; label: string; value: unknown }[];
  /** A confirmed two-value outcome column and its positive value. */
  outcome?: { column: string; positive?: Exclude<Cell, null> };
  /** Columns whose values may carry instruction-like text: never read. */
  hidden?: ReadonlySet<string>;
  privacy?: boolean;
  /** Preferred columns: the pack's amount role and date role, when mapped. */
  measure?: string;
  date?: string;
}

/** Enough for a wide file without crowding the analyst's prompt (about 3,000 tokens at most). */
export const MAX_FACTS = 160;

const prefer = (picks: readonly Pick[], id?: string) => picks.find((p) => p.column.id === id) ?? picks[0];

/**
 * The measure that is summed (monthly totals, top contributors): the pack's amount when given, else the first
 * measure a total makes sense of. A rate, a level or a short scale such as a grade is never summed.
 */
const summed = (picks: readonly Pick[], id?: string) =>
  picks.find((p) => p.column.id === id) ?? picks.find(isAdditive);

function metricFacts(metrics: FactBookInput["metrics"] = []): Fact[] {
  return metrics.flatMap((m) =>
    typeof m.value === "number" ? fact(`metric.${m.id}`, m.label, round(m.value)) : [],
  );
}

function outcomeFacts(input: FactBookInput, cols: Columns): Fact[] {
  const spec = input.outcome;
  if (!spec) return [];
  const values = findColumn(input.table, spec.column).values;
  const present = shapeOf(values).present;
  const positive = spec.positive ?? values.find((v) => v !== null) ?? null;
  const hits = values.filter((v) => v !== null && v === positive).length;
  const groups = cols.categories.filter(
    (c) => c.column.id !== spec.column && shapeOf(c.values).distinct <= 20,
  );
  const breakdowns = rateBreakdowns(input.table, {
    outcome: spec.column,
    positive,
    columns: groups.map((g) => g.column.id),
  });
  return [
    ...fact("outcome.column", "the outcome column", findColumn(input.table, spec.column).column.header),
    ...fact("outcome.positive", "the outcome value counted", label(positive)),
    ...fact("outcome.rate_pct", "percent of filled rows with that outcome", pct(hits, present)),
    ...breakdowns.flatMap((b) =>
      rateFacts(
        groups.find((g) => g.column.id === b.by),
        b.groups,
      ),
    ),
  ];
}

function rateFacts(column: Pick | undefined, groups: readonly { value: string; rate: number }[]): Fact[] {
  const sorted = [...groups].sort((a, b) => b.rate - a.rate);
  const high = sorted[0];
  const low = sorted.at(-1);
  if (!column || !high || !low || sorted.length < 2) return [];
  const key = `outcome.by_${column.slug}`;
  const by = column.column.header;
  return [
    ...fact(
      `${key}.highest`,
      `${by} group with the highest outcome rate (groups of 5 or more rows)`,
      label(high.value),
    ),
    ...fact(
      `${key}.highest_rate_pct`,
      `the highest outcome rate of any ${by} group, in percent`,
      round(high.rate * 100, 1),
    ),
    ...fact(
      `${key}.lowest`,
      `${by} group with the lowest outcome rate (groups of 5 or more rows)`,
      label(low.value),
    ),
    ...fact(
      `${key}.lowest_rate_pct`,
      `the lowest outcome rate of any ${by} group, in percent`,
      round(low.rate * 100, 1),
    ),
  ];
}

/** Trends by month on the date column, or (without one) patterns in file order and by category. */
function timeFacts(cols: Columns, input: FactBookInput): Fact[] {
  const date = prefer(cols.dates, input.date);
  if (date) return trendFacts(date, summed(cols.measures, input.measure));
  const measure = prefer(cols.measures, input.measure);
  const byGroup = measure
    ? cols.categories.slice(0, 2).flatMap((g) => groupMeanFacts(measure, g, "pattern."))
    : [];
  return [...cols.measures.slice(0, 3).flatMap(rowOrderFacts), ...byGroup];
}

function contributorFacts(cols: Columns, input: FactBookInput): Fact[] {
  const measure = summed(cols.measures, input.measure);
  if (!measure) return [];
  const privacy = input.privacy ?? false;
  return cols.categories.slice(0, 3).flatMap((g) => concentrationFacts(measure, g, privacy));
}

/** Every fact, most useful first, capped at `MAX_FACTS`; a computation that fails on odd data adds nothing. */
export function buildFactBook(input: FactBookInput): Fact[] {
  const cols = pickColumns(input.table, input.hidden);
  const privacy = input.privacy ?? false;
  const parts: (() => Fact[])[] = [
    () => fileFacts(input.table),
    () => metricFacts(input.metrics),
    () => timeFacts(cols, input),
    () => contributorFacts(cols, input),
    () => outcomeFacts(input, cols),
    () => relationshipFacts(cols.measures),
    () => cols.measures.flatMap(measureFacts),
    () => cols.categories.flatMap((c) => categoryFacts(c, privacy)),
  ];
  const seen = new Set<string>();
  return parts
    .flatMap(safely)
    .filter((f) => !seen.has(f.key) && Boolean(seen.add(f.key)))
    .slice(0, MAX_FACTS);
}

function safely(part: () => Fact[]): Fact[] {
  try {
    return part();
  } catch {
    // Odd data (one row, all text) must never stop an audit: the part simply adds no facts.
    return [];
  }
}
