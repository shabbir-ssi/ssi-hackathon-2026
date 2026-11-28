import { buildTable } from "@/engine/dataset/build-table";
import { decodeAddress } from "@/engine/detectors/formulas";
import type { Cell, Dataset } from "@/engine/dataset/types";
import type { ToolName } from "@/engine/tools/types";

/**
 * Planted-defect generator building blocks. Every data case is a real CSV file that goes through the app's
 * own parser, plus the exact places the defect was planted. Uploads are CSV only (spec §9 #36), so a CSV
 * never carries formulas: the formula detectors stay in the catalogue and are scored on a sheet built in
 * code (`sheet`), the same canonical shape the retired XLSX parser produced.
 */

/** Mulberry32: small, fast, and the same sequence for the same seed on every machine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export type Random = () => number;
export const int = (r: Random, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
export const pick = <T>(r: Random, items: readonly T[]): T => items[Math.floor(r() * items.length)] as T;
export const money = (r: Random, lo: number, hi: number) => Math.round((lo + r() * (hi - lo)) * 100) / 100;

/** `k` distinct indices from [from, to), sorted. */
export function sample(r: Random, from: number, to: number, k: number): number[] {
  const chosen = new Set<number>();
  while (chosen.size < Math.min(k, to - from)) chosen.add(int(r, from, to - 1));
  return [...chosen].sort((a, b) => a - b);
}

/** A standard normal draw (Box–Muller). */
export const normal = (r: Random) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export const round = (value: number, decimals = 0) => Math.round(value * 10 ** decimals) / 10 ** decimals;

/** The items in a random order (Fisher–Yates). */
export function shuffle<T>(r: Random, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = int(r, 0, i);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/**
 * `n` values spread evenly over [lo, hi] in a random order: one draw from each of n equal slices. Uniform
 * noise by construction, so a detector is scored on finding it, not on the 5% of honest uniform samples a
 * KS test rejects by design.
 */
export function evenSpread(r: Random, n: number, [lo, hi]: [number, number], decimals = 2): number[] {
  const slices = Array.from({ length: n }, (_, i) => round(lo + ((i + r()) / n) * (hi - lo), decimals));
  return shuffle(r, slices);
}

export const isoDate = (r: Random, year = 2026) =>
  `${year}-${String(int(r, 1, 12)).padStart(2, "0")}-${String(int(r, 1, 28)).padStart(2, "0")}`;

const field = (v: Cell) => {
  const text = v === null ? "" : String(v);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function csv(headers: string[], rows: Cell[][]): Uint8Array {
  return new TextEncoder().encode([headers, ...rows].map((row) => row.map(field).join(",")).join("\n"));
}

/** The error texts a spreadsheet writes into a CSV export in place of a broken value. */
export const ERROR_TEXTS = ["#DIV/0!", "#VALUE!", "#REF!", "#NAME?", "#N/A"];

export interface SheetSpec {
  name: string;
  /** Row-major grid starting at A1; the first row is the header. */
  rows: Cell[][];
  /** Address → formula text and its cached value (the value is written into the grid). */
  formulas: Record<string, { f: string; v: number }>;
}

/** A one-sheet dataset with formulas, in the canonical shape (cell provenance from A1). */
export function sheet(spec: SheetSpec): Dataset {
  const grid = spec.rows.map((row) => [...row]);
  for (const [address, { v }] of Object.entries(spec.formulas)) {
    const at = decodeAddress(address);
    if (!at) throw new Error(`bad address ${address}`);
    while (grid.length <= at.row) grid.push([]);
    (grid[at.row] as Cell[])[at.col] = v;
  }
  const [headers = [], ...rows] = grid;
  const table = buildTable({
    id: spec.name,
    origin: spec.name,
    headers: headers.map(String),
    rows,
    locator: { kind: "cell", sheet: spec.name, firstRow: 1, firstCol: 0 },
  });
  const formulas = Object.entries(spec.formulas).map(([cell, { f, v }]) => ({
    table: spec.name,
    cell,
    text: f,
    cached: v,
  }));
  return { sha256: "", format: "csv", tables: [table], formulas };
}

/** Where a defect was planted: a data cell (row, column id), a formula cell, or a literal location. */
export type Plant =
  { table?: string; row: number; column: string } | { sheet: string; cell: string } | { where: string };

/** A real CSV file for the parser, or (formula detectors only) a dataset built in code. */
export type Case = ({ bytes: Uint8Array; fileName: string } | { dataset: Dataset }) & { plants: Plant[] };

export interface Defect {
  tool: ToolName;
  /** Tool arguments; the same for the dirty file and its clean twin. */
  args: Record<string, unknown>;
  /** The same seed gives a dirty file and a clean twin that differ only in the planted defects. */
  make: (seed: number, dirty: boolean) => Case;
}
