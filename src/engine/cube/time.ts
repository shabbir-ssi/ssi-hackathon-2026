import type { Cell, Table } from "../dataset/types";
import { TIME_GRAINS, type CubeDefinition, type Dimension, type TimeGrain } from "./definition";

/**
 * Time hierarchies (Kimball's date dimension): a date column groups by day, ISO week, month, quarter or year.
 * Code labels each level and adds the coarser levels above the one the architect chose, each with its own
 * grouping set, so every cube with a date can be read at every level (day → month → quarter → year).
 */
const LEVELS_ABOVE: Record<TimeGrain, TimeGrain[]> = {
  day: ["month", "quarter", "year"],
  week: ["year"],
  month: ["quarter", "year"],
  quarter: ["year"],
  year: [],
};
const MAX_DIMENSIONS = 12;
const MAX_SETS = 16;

/** Finer levels rank lower; a date dimension with no level groups by the raw value, the finest of all. */
export const timeRank = (d: Pick<Dimension, "timeGrain">) => TIME_GRAINS.indexOf(d.timeGrain ?? "day");

function isoWeek(date: Date): string {
  const t = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const week = Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** The label of one date at one level: 2026-03-14, 2026-W11, 2026-03, 2026-Q1, 2026; null when not a date. */
export function timeLabel(value: Cell, grain: TimeGrain): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(value)) return null;
  const [year = "", month = ""] = value.split("-");
  if (grain === "day") return value.slice(0, 10);
  if (grain === "month") return value.slice(0, 7);
  if (grain === "year") return year;
  if (grain === "quarter") return `${year}-Q${Math.ceil(Number(month) / 3)}`;
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : isoWeek(date);
}

const isDate = (table: Table) => (d: Dimension) =>
  table.columns.find((c) => c.id === d.column)?.physical === "date";

/** The date dimensions with no finer level on the same column: the ones a hierarchy hangs from. */
function finestDates(def: CubeDefinition, table: Table): Dimension[] {
  const dates = def.dimensions.filter(isDate(table));
  return dates.filter((d) => !dates.some((x) => x.column === d.column && timeRank(x) < timeRank(d)));
}

function levelsAbove(
  d: Dimension,
  dimensions: readonly Dimension[],
  taken: ReadonlySet<string>,
): Dimension[] {
  return LEVELS_ABOVE[d.timeGrain ?? "day"].flatMap((level) => {
    const existing = dimensions.find((x) => x.column === d.column && x.timeGrain === level);
    if (existing) return [existing];
    const name = `${d.name}_${level}`.slice(0, 63);
    return taken.has(name) ? [] : [{ name, column: d.column, timeGrain: level }];
  });
}

/** Adds the coarser time levels (and a grouping set for each) above every date dimension of a cube. */
export function withTimeHierarchy(def: CubeDefinition, table: Table): CubeDefinition {
  let dimensions = [...def.dimensions];
  const groupingSets = def.groupingSets.map((s) => [...s]);
  const taken = new Set([...def.dimensions, ...def.measures, ...def.metrics].map((x) => x.name));
  for (const d of finestDates(def, table)) {
    const levels = levelsAbove(d, dimensions, taken);
    const added = levels.filter((l) => !dimensions.includes(l));
    if (levels.length === 0 || dimensions.length + added.length > MAX_DIMENSIONS) continue;
    const hierarchy = [...levels.map((l) => l.name).reverse(), d.name];
    dimensions = [...dimensions.map((x) => (x === d ? { ...x, hierarchy } : x)), ...added];
    for (const l of levels) {
      taken.add(l.name);
      const present = groupingSets.some((s) => s.length === 1 && s[0] === l.name);
      if (!present && groupingSets.length < MAX_SETS) groupingSets.push([l.name]);
    }
  }
  return { ...def, dimensions, groupingSets };
}
