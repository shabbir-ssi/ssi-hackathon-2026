/**
 * The canonical dataset (spec §5.5). Every parser produces this shape; everything downstream reads only this.
 * Values are stored column by column; `locate` turns (table, row, column) back into a cell, line or path.
 */

export const FORMATS = ["csv", "xlsx", "json", "xml"] as const;
export type Format = (typeof FORMATS)[number];

export const PHYSICAL_TYPES = ["number", "boolean", "date", "string", "empty"] as const;
export type PhysicalType = (typeof PHYSICAL_TYPES)[number];

export const SEMANTIC_TYPES = [
  "id",
  "name",
  "email",
  "phone",
  "card",
  "iban",
  "currency",
  "percent",
  "quantity",
  "hours",
  "date",
  "category",
  "text",
  "gender",
  "special",
] as const;
export type SemanticType = (typeof SEMANTIC_TYPES)[number];

export type Cell = string | number | boolean | null;

export interface Column {
  id: string;
  header: string;
  physical: PhysicalType;
  semantic?: SemanticType;
  /** Personal data: never sent to a model unmasked. */
  masked?: boolean;
  /** GDPR Article 9 category: never sent to a model at all. */
  specialCategory?: boolean;
}

/** How to turn a row and column index back into the place it came from. */
export type Locator =
  | { kind: "line"; headerLine: number }
  | { kind: "cell"; sheet: string; firstRow: number; firstCol: number }
  | { kind: "path"; base: string };

export interface Table {
  id: string;
  origin: string;
  rows: number;
  parentTable?: string;
  columns: Column[];
  /** values[c][r] is column c, row r. */
  values: Cell[][];
  locator: Locator;
  /** For child tables: the parent row each row belongs to. */
  parentRows?: number[];
}

export interface Formula {
  table: string;
  cell: string;
  text: string;
  cached: Cell;
}

export interface SheetMeta {
  table: string;
  hiddenRows: number[];
  hiddenCols: number[];
  merged: string[];
  namedRanges: Record<string, string>;
}

export interface Dataset {
  sha256: string;
  format: Format;
  tables: Table[];
  formulas?: Formula[];
  sheetMeta?: SheetMeta[];
  /** Things the parser noticed and reported instead of acting on (e.g. external links). */
  notices?: string[];
}
