import { columnLetters } from "../dataset/locate";
import type { Cell, Dataset, Formula, Table } from "../dataset/types";

/** Formula text helpers for the spreadsheet detectors. Formulas are read as text; nothing is evaluated. */

export interface Address {
  col: number;
  row: number;
}

const REF = /(\$?)([A-Z]{1,3})(\$?)(\d+)/g;

export function decodeAddress(address: string): Address | null {
  const match = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(address);
  if (!match?.[1] || !match[2]) return null;
  const col = [...match[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return { col, row: Number(match[2]) - 1 };
}

export const encodeAddress = ({ col, row }: Address) => `${columnLetters(col)}${row + 1}`;

/** Drops quoted strings and sheet-qualified names so they are not mistaken for references or numbers. */
const stripStrings = (text: string) => text.replace(/"[^"]*"/g, '""').replace(/'[^']*'!/g, "");

/** Relative (R1C1) form: copies of one formula down a column all read the same. */
export function relativeForm(text: string, at: Address): string {
  return stripStrings(text).replace(REF, (...groups: string[]) => {
    const [whole = "", colAbs, letters, rowAbs, digits] = groups;
    const ref = decodeAddress(`${letters}${digits}`);
    if (!ref) return whole;
    const c = colAbs ? `C${ref.col + 1}` : `C[${ref.col - at.col}]`;
    const r = rowAbs ? `R${ref.row + 1}` : `R[${ref.row - at.row}]`;
    return `${r}${c}`;
  });
}

/** Numeric literals typed into a formula, ignoring references, 0 and 1, and a ROUND's digits argument. */
export function literals(text: string): number[] {
  const body = stripStrings(text)
    .replace(/\b(ROUND|ROUNDUP|ROUNDDOWN|FIXED|TRUNC)\(([^()]*),\s*-?\d+\s*\)/gi, "$1($2)")
    .replace(REF, "ref");
  const found = body.match(/(?<![A-Za-z_\d.])\d+(?:\.\d+)?(?![\d.(A-Za-z_])/g) ?? [];
  return found.map(Number).filter((n) => n !== 0 && n !== 1);
}

/** Formulas grouped by table (sheet), optionally only one table. */
export function formulasOf(dataset: Dataset, table?: string): Formula[] {
  return (dataset.formulas ?? []).filter((f) => !table || f.table === table);
}

/** The value at a sheet address inside a table read from a sheet (null outside the table's data rows). */
export function cellAt(table: Table, at: Address): Cell {
  if (table.locator.kind !== "cell") return null;
  const r = at.row - table.locator.firstRow;
  const c = at.col - table.locator.firstCol;
  if (r < 0 || r >= table.rows) return null;
  return table.values[c]?.[r] ?? null;
}

export const formulaWhere = (f: Formula) => `${f.table}!${f.cell}`;
