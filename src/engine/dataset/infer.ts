import type { Cell, PhysicalType } from "./types";

/** A column takes a type when at least this share of its non-empty values parse as it. */
const TYPE_SHARE = 0.95;

const NUMBER = /^[-+(]?[$£€]?\s?\d{1,3}(,\d{3})*(\.\d+)?\)?%?$|^[-+]?\d*\.?\d+(e[-+]?\d+)?%?$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const BOOLEAN = new Map([
  ["true", true],
  ["false", false],
]);
const EMPTY = new Set(["", "n/a", "na", "null", "none", "-", "—"]);

export function isEmpty(value: Cell): boolean {
  return value === null || (typeof value === "string" && EMPTY.has(value.trim().toLowerCase()));
}

export function parseNumber(value: Cell): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!NUMBER.test(text)) return null;
  const negative = text.startsWith("(") && text.endsWith(")");
  const n = Number(text.replace(/[$£€,()%\s+]/g, ""));
  if (!Number.isFinite(n)) return null;
  const signed = negative ? -Math.abs(n) : n;
  return text.endsWith("%") ? signed / 100 : signed;
}

export function parseDate(value: Cell): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!ISO_DATE.test(text)) return null;
  const time = Date.parse(text.length === 10 ? `${text}T00:00:00Z` : text);
  return Number.isNaN(time) ? null : text.slice(0, 10);
}

function parseBoolean(value: Cell): boolean | null {
  if (typeof value === "boolean") return value;
  return typeof value === "string" ? (BOOLEAN.get(value.trim().toLowerCase()) ?? null) : null;
}

const PARSERS: [Exclude<PhysicalType, "string" | "empty">, (v: Cell) => Cell][] = [
  ["boolean", parseBoolean],
  ["number", parseNumber],
  ["date", parseDate],
];

/** Decides a column's physical type and returns its values converted to that type. */
export function inferColumn(raw: Cell[]): { physical: PhysicalType; values: Cell[] } {
  const present = raw.filter((v) => !isEmpty(v));
  if (present.length === 0) return { physical: "empty", values: raw.map(() => null) };
  for (const [physical, parse] of PARSERS) {
    const parsed = present.filter((v) => parse(v) !== null).length;
    if (parsed / present.length >= TYPE_SHARE) {
      // Values that don't parse are kept as written, so validity checks can count them.
      return { physical, values: raw.map((v) => (isEmpty(v) ? null : (parse(v) ?? String(v).trim()))) };
    }
  }
  return { physical: "string", values: raw.map((v) => (isEmpty(v) ? null : String(v).trim())) };
}
