import type { Table } from "./types";

/** Spreadsheet column letters for a zero-based index: 0 → A, 25 → Z, 26 → AA. */
export function columnLetters(index: number): string {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

/** Where a value came from: "Sheet1!C14", "line 7", or "$.orders[3].total". */
export function locate(table: Table, row: number, column: number): string {
  const loc = table.locator;
  const header = table.columns[column]?.header ?? String(column);
  switch (loc.kind) {
    case "line":
      return `line ${loc.headerLine + row + 1}, ${header}`;
    case "cell":
      return `${loc.sheet}!${columnLetters(loc.firstCol + column)}${loc.firstRow + row + 1}`;
    case "path":
      return `${loc.base}[${row}].${header}`;
  }
}
