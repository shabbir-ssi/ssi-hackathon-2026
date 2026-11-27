import { hypergeometric } from "./distributions";

/**
 * Fisher's exact test for a 2×2 table [[a, b], [c, d]], two-sided: the sum of the probabilities of every
 * table with the same margins that is no more likely than the observed one.
 */
export function fisherExact(a: number, b: number, c: number, d: number): number {
  const rowTop = a + b;
  const colLeft = a + c;
  const total = a + b + c + d;
  const observed = hypergeometric(a, total, colLeft, rowTop);
  const low = Math.max(0, rowTop - (total - colLeft));
  const high = Math.min(rowTop, colLeft);
  let p = 0;
  for (let k = low; k <= high; k += 1) {
    const prob = hypergeometric(k, total, colLeft, rowTop);
    if (prob <= observed * (1 + 1e-7)) p += prob;
  }
  return Math.min(1, p);
}
