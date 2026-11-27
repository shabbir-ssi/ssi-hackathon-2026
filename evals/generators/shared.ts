import * as XLSX from "xlsx";
import type { Cell } from "@/engine/dataset/types";
import type { ToolName } from "@/engine/tools/types";

/**
 * Planted-defect generator building blocks. Every case is a real file (CSV text or an XLSX written by
 * SheetJS) that goes through the app's own parser, plus the exact places the defect was planted.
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

export const isoDate = (r: Random, year = 2026) =>
  `${year}-${String(int(r, 1, 12)).padStart(2, "0")}-${String(int(r, 1, 28)).padStart(2, "0")}`;

const field = (v: Cell) => {
  const text = v === null ? "" : String(v);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export function csv(headers: string[], rows: Cell[][]): Uint8Array {
  return new TextEncoder().encode([headers, ...rows].map((row) => row.map(field).join(",")).join("\n"));
}

export interface SheetSpec {
  name: string;
  rows: Cell[][];
  /** Address → formula text and its cached value. */
  formulas?: Record<string, { f: string; v: number }>;
  /** Address → Excel error code (0x07 #DIV/0!, 0x17 #REF!, 0x2A #N/A …). */
  errors?: Record<string, number>;
}

export const ERROR_CODES: Record<number, string> = {
  0x07: "#DIV/0!",
  0x0f: "#VALUE!",
  0x17: "#REF!",
  0x1d: "#NAME?",
  0x2a: "#N/A",
};

export function workbook(sheets: SheetSpec[]): Uint8Array {
  const book = XLSX.utils.book_new();
  for (const spec of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(spec.rows);
    for (const [address, { f, v }] of Object.entries(spec.formulas ?? {})) sheet[address] = { t: "n", v, f };
    for (const [address, code] of Object.entries(spec.errors ?? {})) {
      sheet[address] = { t: "e", v: code, w: ERROR_CODES[code] ?? "#REF!" };
    }
    XLSX.utils.book_append_sheet(book, sheet, spec.name);
  }
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}

/** Where a defect was planted: a data cell (row, column id), a formula cell, or a literal location. */
export type Plant =
  { table?: string; row: number; column: string } | { sheet: string; cell: string } | { where: string };

export interface Case {
  bytes: Uint8Array;
  fileName: string;
  plants: Plant[];
}

export interface Defect {
  tool: ToolName;
  /** Tool arguments; the same for the dirty file and its clean twin. */
  args: Record<string, unknown>;
  /** The same seed gives a dirty file and a clean twin that differ only in the planted defects. */
  make: (seed: number, dirty: boolean) => Case;
}
