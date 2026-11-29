import type { Table } from "../dataset/types";
import { grainRepeat } from "./validate";

/**
 * Grains code has tested on the table (spec §5.2, cube architect): single columns, then pairs, whose values
 * identify one row (rows identical in every column aside). The architect picks one; code never asks it to guess
 * which columns are unique. Masked and special-category columns are never offered.
 */
const MAX_GRAINS = 4;
/** Pairs are formed from the columns with the most distinct values. */
const PAIR_POOL = 8;

function distinctCount(table: Table, c: number): number {
  return new Set((table.values[c] ?? []).map((v) => JSON.stringify(v ?? null))).size;
}

const ID_NAME = /(^|[\s_-])(id|no|num|number|code|line|key|ref|sku)$/i;
/** Amounts are never part of a grain: a column of non-whole numbers is left out. */
const isAmount = (table: Table, c: number) =>
  table.columns[c]?.physical === "number" &&
  (table.values[c] ?? []).some((v) => typeof v === "number" && !Number.isInteger(v));

/** Above this many distinct values a dimension needs a topN (the rest fold into "Other"). */
const MANY_VALUES = 20;

/** What the architect needs to know beyond the card: date columns (time hierarchies) and many-valued ones (topN). */
export function cubeHints(table: Table): { dates: string[]; highCardinality: string[] } {
  const usable = table.columns
    .map((col, i) => ({ col, i }))
    .filter(({ col }) => !col.masked && !col.specialCategory);
  return {
    dates: usable.filter(({ col }) => col.physical === "date").map(({ col }) => col.id),
    highCardinality: usable
      .filter(({ col, i }) => col.physical === "string" && distinctCount(table, i) > MANY_VALUES)
      .map(({ col }) => col.id),
  };
}

export function grainCandidates(table: Table): string[][] {
  const usable = table.columns
    .map((col, i) => ({ id: col.id, i, distinct: distinctCount(table, i), col, named: ID_NAME.test(col.id) }))
    .filter((c) => !c.col.masked && !c.col.specialCategory && c.distinct > 1 && !isAmount(table, c.i))
    .sort((a, b) => Number(b.named) - Number(a.named) || b.distinct - a.distinct || a.i - b.i);
  const singles = usable.filter((c) => grainRepeat(table, [c.i]) < 0).map((c) => [c.id]);
  if (singles.length > 0) return singles.slice(0, MAX_GRAINS);
  const pool = usable.slice(0, PAIR_POOL);
  const pairs: string[][] = [];
  for (let a = 0; a < pool.length && pairs.length < MAX_GRAINS; a += 1)
    for (let b = a + 1; b < pool.length && pairs.length < MAX_GRAINS; b += 1) {
      const x = pool[a];
      const y = pool[b];
      if (x && y && grainRepeat(table, [x.i, y.i]) < 0) pairs.push([x.id, y.id]);
    }
  return pairs;
}
