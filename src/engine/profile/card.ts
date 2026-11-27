import type { Cell } from "../dataset/types";
import { maskValue } from "../mask/mask";
import type { ColumnProfile } from "./column";
import type { FactSheet, TableProfile } from "./fact-sheet";

/**
 * The data card (spec §3 "Data card"): the only description of the data a model ever sees. Built by code
 * from the fact sheet: personal values masked, special-category columns withheld, wide tables pruned to
 * the columns in focus, and the whole card held to a token budget.
 */
export const CARD_LIMITS = { maxColumns: 60, maxTokens: 2000, valueChars: 40 } as const;

export interface CardOptions {
  /** Column ids or headers the question or plan names; used to prune tables wider than maxColumns. */
  focus?: readonly string[];
  maxTokens?: number;
}

export interface DataCard {
  text: string;
  tokens: number;
  withheld: string[];
  pruned: number;
}

/** Rough token count for budgeting (≈ 4 characters per token for English and numbers). */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

const compact = (n: number) => String(Number(n.toPrecision(6)));
const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;

function shown(value: Cell, column: ColumnProfile): string {
  const safe = column.masked ? maskValue(value, column.semantic) : value;
  const text = String(safe);
  return text.length > CARD_LIMITS.valueChars ? `${text.slice(0, CARD_LIMITS.valueChars)}…` : text;
}

function range(column: ColumnProfile): string | null {
  if (column.numeric) return `range ${compact(column.numeric.min)}…${compact(column.numeric.max)}`;
  if (column.dates) return `range ${column.dates.min}…${column.dates.max}`;
  return null;
}

function columnLine(column: ColumnProfile, topN: number): string {
  const type = column.semantic ? `${column.physical}/${column.semantic}` : column.physical;
  const top = column.top.slice(0, topN).map((t) => `${shown(t.value, column)} (${t.count})`);
  const parts = [
    `- ${column.header} [${column.column}] ${type}`,
    `null ${percent(1 - column.completeness)}`,
    column.validity < 1 ? `valid ${percent(column.validity)}` : null,
    column.isKey ? "key" : `${column.distinct} distinct`,
    range(column),
    top.length > 0 ? `top: ${top.join(", ")}` : null,
    column.masked ? "masked" : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

function selectColumns(table: TableProfile, focus: readonly string[]): ColumnProfile[] {
  const allowed = table.columns.filter((c) => !c.special);
  if (allowed.length <= CARD_LIMITS.maxColumns) return allowed;
  const wanted = new Set(focus.map((f) => f.toLowerCase()));
  const named = allowed.filter(
    (c) => wanted.has(c.column.toLowerCase()) || wanted.has(c.header.toLowerCase()),
  );
  return (named.length > 0 ? named : allowed).slice(0, CARD_LIMITS.maxColumns);
}

function tableBlock(table: TableProfile, columns: readonly ColumnProfile[], topN: number): string {
  const notes = [
    table.duplicateRows > 0 ? `${table.duplicateRows} duplicate rows` : null,
    table.latestRecord ? `latest record ${table.latestRecord}` : null,
  ].filter(Boolean);
  const head = `## ${table.table} (${table.rows} rows, ${table.columns.length} columns)${notes.length ? ` · ${notes.join(" · ")}` : ""}`;
  return [head, ...columns.map((c) => columnLine(c, topN))].join("\n");
}

function render(
  sheet: FactSheet,
  picks: Map<string, ColumnProfile[]>,
  topN: number,
  footer: string[],
): string {
  const blocks = sheet.tables.map((t) => tableBlock(t, picks.get(t.table) ?? [], topN));
  return [`# Data card (${sheet.format})`, ...blocks, ...footer].join("\n\n");
}

export function buildDataCard(sheet: FactSheet, options: CardOptions = {}): DataCard {
  const budget = options.maxTokens ?? CARD_LIMITS.maxTokens;
  const picks = new Map(sheet.tables.map((t) => [t.table, selectColumns(t, options.focus ?? [])]));
  const withheld = sheet.tables.flatMap((t) => t.columns.filter((c) => c.special).map((c) => c.header));
  const kept = [...picks.values()].reduce((n, cols) => n + cols.length, 0);
  const pruned = sheet.tables.reduce((n, t) => n + t.columns.length, 0) - withheld.length - kept;
  const footer = [
    withheld.length > 0 ? `${withheld.length} special-category column(s) withheld.` : "",
    pruned > 0 ? `${pruned} column(s) not shown; ask about them by name.` : "",
    ...sheet.limits,
  ].filter(Boolean);
  // Fewer example values per column until the card fits the budget.
  let text = "";
  for (const topN of [5, 3, 1, 0]) {
    text = render(sheet, picks, topN, footer);
    if (estimateTokens(text) <= budget) break;
  }
  return { text, tokens: estimateTokens(text), withheld, pruned };
}

/** Up to `n` distinct example values for one column, masked when the column holds personal data. */
export function maskedSamples(values: readonly Cell[], column: ColumnProfile, n = 5): string[] {
  if (column.special) return [];
  const distinct = [...new Set(values.filter((v) => v !== null))].slice(0, n);
  return distinct.map((v) => shown(v, column));
}
