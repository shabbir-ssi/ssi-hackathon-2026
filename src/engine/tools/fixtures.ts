import { table } from "../cube/fixtures";
import type { Cell, Dataset } from "../dataset/types";

/** Small seeded building blocks shared by the tool and statistics tests. */

export const dataset = (...tables: ReturnType<typeof table>[]): Dataset => ({
  sha256: "x",
  format: "csv",
  tables,
});

/** One table called "t" from columns given as name → values. */
export function columns(data: Record<string, Cell[]>): Dataset {
  const names = Object.keys(data);
  const rows = Math.max(0, ...names.map((name) => data[name]?.length ?? 0));
  return dataset(
    table(
      "t",
      names,
      Array.from({ length: rows }, (_, r) => names.map((name) => data[name]?.[r] ?? null)),
    ),
  );
}

/** A repeatable stream of numbers in [0, 1) (a linear congruential generator; fine for test data). */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4_294_967_296;
  };
}

/** Standard normal draws from a uniform stream (Box–Muller). */
export function normal(next: () => number): () => number {
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

export const fill = <T>(n: number, make: (i: number) => T): T[] =>
  Array.from({ length: n }, (_, i) => make(i));
