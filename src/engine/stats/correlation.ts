import { mean, ranks, sum } from "./basic";
import { tTwoSided } from "./distributions";

/** Spearman rank correlation with Benjamini–Hochberg control (spec §5.9.3: never stated as a cause). */

export function pearson(x: readonly number[], y: readonly number[]): number {
  const mx = mean(x);
  const my = mean(y);
  const dx = x.map((v) => v - mx);
  const dy = y.map((v) => v - my);
  return (
    sum(dx.map((v, i) => v * (dy[i] ?? 0))) / Math.sqrt(sum(dx.map((v) => v * v)) * sum(dy.map((v) => v * v)))
  );
}

export function spearman(x: readonly number[], y: readonly number[]): { rho: number; p: number; n: number } {
  const n = x.length;
  const rho = pearson(ranks(x), ranks(y));
  if (n < 4 || Math.abs(rho) >= 1) return { rho, p: Math.abs(rho) >= 1 ? 0 : 1, n };
  const t = rho * Math.sqrt((n - 2) / (1 - rho * rho));
  return { rho, p: tTwoSided(t, n - 2), n };
}

/** Which p-values stay significant at false-discovery rate q (step-up procedure). */
export function benjaminiHochberg(pValues: readonly number[], q = 0.05): boolean[] {
  const m = pValues.length;
  const order = pValues.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  let cutoff = -1;
  order.forEach(([p], rank) => {
    if (p <= ((rank + 1) / m) * q) cutoff = rank;
  });
  const keep = new Array<boolean>(m).fill(false);
  for (let rank = 0; rank <= cutoff; rank += 1) keep[order[rank]?.[1] ?? 0] = true;
  return keep;
}

/** Benjamini–Hochberg adjusted p-values (q-values): p·m ÷ rank, made monotone from the largest down. */
export function bhAdjust(pValues: readonly number[]): number[] {
  const m = pValues.length;
  const order = pValues.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const adjusted = new Array<number>(m).fill(1);
  let running = 1;
  for (let rank = m - 1; rank >= 0; rank -= 1) {
    const [p, index] = order[rank] ?? [1, 0];
    running = Math.min(running, (p * m) / (rank + 1));
    adjusted[index] = running;
  }
  return adjusted;
}
