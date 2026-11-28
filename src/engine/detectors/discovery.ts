import { z } from "zod";
import type { Table } from "../dataset/types";
import { findColumn, findTable, hitAt, pairArg, tableArg, type ColumnRef } from "../tools/table";
import { notApplicable, output, type Hit, type Tool } from "../tools/types";
import { codesOf, numericView, shapeOf } from "../tools/views";

/**
 * Discovery detectors (spec §5.9.8): rules nobody declared, found from the data itself. `conditional_constant`
 * finds a column coded two ways; `arithmetic_identity` finds a column that should be a + b or a × b.
 */

const ORDERED_SHARE = 0.99;
const BY_VALUES = { min: 2, max: 20 };
const GROUP_ROWS = 20;

const at = (xs: Float64Array, r: number) => xs[r] ?? Number.NaN;

/** Share of rows (with a number in both) where low ≤ high. */
function orderedShare(low: Float64Array, high: Float64Array): number {
  let both = 0;
  let ordered = 0;
  for (let r = 0; r < low.length; r += 1) {
    const a = low[r] ?? Number.NaN;
    const b = high[r] ?? Number.NaN;
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    both += 1;
    if (a <= b) ordered += 1;
  }
  return both === 0 ? 0 : ordered / both;
}

interface GapGroup {
  n: number;
  gap: number;
  varies: boolean;
}

/**
 * For each group of `by`: how many rows have both numbers, and whether high − low takes one value. Stops
 * as soon as every group's gap varies, which on ordinary data is within the first few dozen rows.
 */
function gapGroups(low: Float64Array, high: Float64Array, by: ColumnRef): GapGroup[] {
  const { codes, labels } = codesOf(by.values);
  const groups: GapGroup[] = labels.map(() => ({ n: 0, gap: Number.NaN, varies: false }));
  let fixed = groups.length;
  for (let r = 0; r < low.length && fixed > 0; r += 1) {
    const gap = at(high, r) - at(low, r);
    const group = groups[codes[r] ?? -1];
    if (!group || group.varies || Number.isNaN(gap)) continue;
    group.n += 1;
    if (group.n === 1) group.gap = gap;
    else if (gap !== group.gap) {
      group.varies = true;
      fixed -= 1;
    }
  }
  return groups;
}

interface Ordered {
  low: ColumnRef;
  high: ColumnRef;
}

/** Rows of every group whose gap is one fixed value while another group's gap varies. */
function fixedGapHits({ low, high }: Ordered, by: ColumnRef): Hit[] {
  const groups = gapGroups(numericView(low.values).values, numericView(high.values).values, by);
  if (!groups.some((g) => g.varies)) return [];
  const { codes, labels } = codesOf(by.values);
  const fixed = new Set(groups.flatMap((g, code) => (g.n >= GROUP_ROWS && !g.varies ? [code] : [])));
  if (fixed.size === 0) return [];
  const hits: Hit[] = [];
  codes.forEach((code, r) => {
    const group = groups[code];
    if (!group || !fixed.has(code)) return;
    const what = `${high.column.header} − ${low.column.header} is always ${group.gap}`;
    hits.push(
      hitAt(by, r, `${what} when ${by.column.header} = ${String(labels[code])}, and varies otherwise`),
    );
  });
  return hits;
}

function categories(t: Table, exclude: ColumnRef[]): ColumnRef[] {
  const skip = new Set(exclude.map((ref) => ref.index));
  return t.columns.flatMap((c, index) => {
    const distinct = skip.has(index) ? 0 : shapeOf(t.values[index] ?? []).distinct;
    return distinct >= BY_VALUES.min && distinct <= BY_VALUES.max ? [findColumn(t, c.id)] : [];
  });
}

function orient(a: ColumnRef, b: ColumnRef): Ordered | null {
  const [x, y] = [numericView(a.values).values, numericView(b.values).values];
  if (orderedShare(x, y) >= ORDERED_SHARE) return { low: a, high: b };
  return orderedShare(y, x) >= ORDERED_SHARE ? { low: b, high: a } : null;
}

const conditionalArgs = pairArg.extend({ by: z.string().min(1).optional() });

export const conditionalConstant: Tool<z.infer<typeof conditionalArgs>> = {
  name: "conditional_constant",
  family: "integrity",
  rule: "inconsistent coding: one numeric column ≤ the other in ≥ 99% of rows, and inside one value of a 2–20 value category (≥ 20 rows) their gap is one fixed number while it varies in another",
  args: conditionalArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const a = findColumn(t, args.a);
    const b = findColumn(t, args.b);
    if (numericView(a.values).n === 0 || numericView(b.values).n === 0)
      return notApplicable("both columns must hold numbers");
    const ordered = orient(a, b);
    if (!ordered) return output([], { ordered: 0 });
    const by = args.by ? [findColumn(t, args.by)] : categories(t, [a, b]);
    const found = by
      .map((ref) => ({ ref, hits: fixedGapHits(ordered, ref) }))
      .filter((f) => f.hits.length > 0);
    return output(
      found.flatMap((f) => f.hits),
      { ordered: 1, by: found.map((f) => f.ref.column.id).join(", ") || null },
    );
  },
};

const HOLD_SHARE = 0.99;
const MIN_ROWS = 10;
const identityArgs = tableArg.extend({ columns: z.array(z.string().min(1)).min(3).max(60).optional() });

type Triple = [result: Float64Array, a: Float64Array, b: Float64Array];
const OPS = [
  { sign: "+", apply: (a: number, b: number) => a + b },
  { sign: "×", apply: (a: number, b: number) => a * b },
] as const;
type Op = (typeof OPS)[number];

const off = (value: number, expected: number) =>
  Math.abs(value - expected) > Math.max(0.01, 0.0001 * Math.abs(value));

/** Rows where result ≠ a op b, or null as soon as more than 1% of the table's rows break the identity. */
function exceptions([result, a, b]: Triple, op: Op): number[] | null {
  const limit = (1 - HOLD_SHARE) * result.length;
  const rows: number[] = [];
  let complete = 0;
  for (let r = 0; r < result.length; r += 1) {
    const expected = op.apply(at(a, r), at(b, r));
    const value = at(result, r);
    if (Number.isNaN(expected) || Number.isNaN(value)) continue;
    complete += 1;
    if (off(value, expected) && rows.push(r) > limit) return null;
  }
  return complete >= MIN_ROWS && rows.length <= (1 - HOLD_SHARE) * complete ? rows : null;
}

/** An identity that only holds because one operand does nothing (+ 0, × 1) is a copy, not arithmetic. */
function isCopy([result, a, b]: Triple): boolean {
  const same = (x: Float64Array) => exceptions([result, x, new Float64Array(x.length)], OPS[0]) !== null;
  return same(a) || same(b);
}

interface Identity {
  result: ColumnRef;
  a: ColumnRef;
  b: ColumnRef;
  op: Op;
  rows: number[];
}

/** Every way three columns can form result = a op b (each column takes the result's place in turn). */
function identitiesOf(refs: [ColumnRef, ColumnRef, ColumnRef]): Identity[] {
  return [0, 1, 2].flatMap((i) => {
    const [result, a, b] = [refs[i], refs[(i + 1) % 3], refs[(i + 2) % 3]] as [
      ColumnRef,
      ColumnRef,
      ColumnRef,
    ];
    const triple = [result, a, b].map((ref) => numericView(ref.values).values) as Triple;
    return OPS.flatMap((op) => {
      const rows = exceptions(triple, op);
      return rows && !isCopy(triple) ? [{ result, a, b, op, rows }] : [];
    });
  });
}

function triples(refs: ColumnRef[]): [ColumnRef, ColumnRef, ColumnRef][] {
  return refs.flatMap((a, i) =>
    refs
      .slice(i + 1)
      .flatMap((b, j) => refs.slice(i + j + 2).map((c): [ColumnRef, ColumnRef, ColumnRef] => [a, b, c])),
  );
}

const label = (i: Identity) => `${i.result.column.id} = ${i.a.column.id} ${i.op.sign} ${i.b.column.id}`;

export const arithmeticIdentity: Tool<z.infer<typeof identityArgs>> = {
  name: "arithmetic_identity",
  family: "integrity",
  rule: "a column that equals a + b, a − b or a × b of two others in ≥ 99% of rows, within max(0.01, 0.0001 × |c|); the exceptions are the hits",
  args: identityArgs,
  run(dataset, args) {
    const t = findTable(dataset, args.table);
    const ids = args.columns ?? t.columns.filter((c) => c.physical === "number").map((c) => c.id);
    const refs = ids.map((id) => findColumn(t, id)).filter((ref) => shapeOf(ref.values).distinct > 1);
    if (refs.length < 3) return notApplicable("needs three numeric columns that vary");
    const found = triples(refs).flatMap(identitiesOf);
    const hits = found.flatMap((i) =>
      i.rows.map((r) =>
        hitAt(
          i.result,
          r,
          `${i.result.column.header} ${String(i.result.values[r])} ≠ ${i.a.column.header} ${String(i.a.values[r])} ${i.op.sign} ${i.b.column.header} ${String(i.b.values[r])}`,
        ),
      ),
    );
    return output(hits, {
      identities: found.length,
      ...Object.fromEntries(found.map((i, n) => [`identity_${n + 1}`, label(i)])),
    });
  },
};
