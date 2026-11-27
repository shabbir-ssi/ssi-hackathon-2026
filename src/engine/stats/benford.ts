/** Benford first-digit screening with Nigrini's MAD conformity bands (spec §5.9.3). */

export const BENFORD_EXPECTED = Array.from({ length: 9 }, (_, i) => Math.log10(1 + 1 / (i + 1)));

const BANDS: [number, string][] = [
  [0.006, "close conformity"],
  [0.012, "acceptable conformity"],
  [0.015, "marginal conformity"],
];

export type BenfordResult =
  | { applicable: true; mad: number; conformity: string; observed: number[]; n: number }
  | { applicable: false; reason: string };

function firstDigit(value: number): number {
  const digits = Math.abs(value).toExponential();
  return Number(digits[0]);
}

export function benford(values: readonly number[]): BenfordResult {
  const usable = values.filter((v) => Number.isFinite(v) && v !== 0);
  if (usable.length < 300) return { applicable: false, reason: "needs at least 300 non-zero values" };
  const magnitudes = usable.map((v) => Math.log10(Math.abs(v)));
  if (Math.max(...magnitudes) - Math.min(...magnitudes) < 2) {
    return { applicable: false, reason: "values span less than 2 orders of magnitude" };
  }
  const counts = new Array<number>(9).fill(0);
  for (const v of usable) counts[firstDigit(v) - 1] = (counts[firstDigit(v) - 1] ?? 0) + 1;
  const observed = counts.map((c) => c / usable.length);
  const mad = observed.reduce((acc, share, i) => acc + Math.abs(share - (BENFORD_EXPECTED[i] ?? 0)), 0) / 9;
  const conformity = BANDS.find(([limit]) => mad <= limit)?.[1] ?? "nonconformity";
  return { applicable: true, mad, conformity, observed, n: usable.length };
}
