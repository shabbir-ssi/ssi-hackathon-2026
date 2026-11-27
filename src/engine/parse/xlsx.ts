import * as XLSX from "xlsx";
import { buildTable } from "../dataset/build-table";
import type { Cell, Formula, SheetMeta, Table } from "../dataset/types";
import { assertSheetCount } from "../safety/limits";
import { inspectXlsx } from "../safety/xlsx";

/** XLSX: the first non-empty row of each sheet's used range is the header; cells keep their addresses. */
export interface XlsxResult {
  tables: Table[];
  formulas: Formula[];
  sheetMeta: SheetMeta[];
  notices: string[];
}

function cellValue(cell: XLSX.CellObject | undefined): Cell {
  if (!cell) return null;
  if (cell.t === "e") return cell.w ?? "#ERROR!";
  if (cell.v instanceof Date) return cell.v.toISOString().slice(0, 10);
  if (typeof cell.v === "number" || typeof cell.v === "string" || typeof cell.v === "boolean") return cell.v;
  return null;
}

function readGrid(
  sheet: XLSX.WorkSheet,
  range: XLSX.Range,
  onFormula: (address: string, cell: XLSX.CellObject) => void,
): Cell[][] {
  const grid: Cell[][] = [];
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row: Cell[] = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const address = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[address] as XLSX.CellObject | undefined;
      if (cell?.f) onFormula(address, cell);
      row.push(cellValue(cell));
    }
    grid.push(row);
  }
  return grid;
}

const nonEmpty = (row: Cell[]) => row.some((v) => v !== null && v !== "");

function sheetMeta(sheet: XLSX.WorkSheet, id: string, names: Record<string, string>): SheetMeta {
  const hiddenIndices = (items: { hidden?: boolean }[] | undefined) =>
    (items ?? []).flatMap((item, i) => (item?.hidden ? [i + 1] : []));
  return {
    table: id,
    hiddenRows: hiddenIndices(sheet["!rows"]),
    hiddenCols: hiddenIndices(sheet["!cols"]),
    merged: (sheet["!merges"] ?? []).map((m) => XLSX.utils.encode_range(m)),
    namedRanges: names,
  };
}

function readSheet(
  sheet: XLSX.WorkSheet,
  name: string,
  names: Record<string, string>,
  out: XlsxResult,
): void {
  if (!sheet["!ref"]) return;
  const range = XLSX.utils.decode_range(sheet["!ref"]);
  const grid = readGrid(sheet, range, (address, cell) =>
    out.formulas.push({ table: name, cell: address, text: cell.f ?? "", cached: cellValue(cell) }),
  );
  const headerIndex = grid.findIndex(nonEmpty);
  if (headerIndex < 0) return;
  const rows = grid.slice(headerIndex + 1);
  while (rows.length > 0 && !nonEmpty(rows[rows.length - 1] ?? [])) rows.pop();
  const headers = (grid[headerIndex] ?? []).map((v) => (v === null ? "" : String(v)));
  out.tables.push(
    buildTable({
      id: name,
      origin: `${name}!${sheet["!ref"]}`,
      headers,
      rows,
      locator: { kind: "cell", sheet: name, firstRow: range.s.r + headerIndex + 1, firstCol: range.s.c },
    }),
  );
  out.sheetMeta.push(sheetMeta(sheet, name, names));
}

export function parseXlsx(bytes: Uint8Array): XlsxResult {
  const zip = inspectXlsx(bytes);
  // cellStyles is needed for row and column properties (hidden rows and columns).
  const workbook = XLSX.read(bytes, {
    type: "array",
    cellFormula: true,
    cellNF: true,
    cellDates: true,
    cellStyles: true,
    bookVBA: false,
  });
  assertSheetCount(workbook.SheetNames.length);
  const names = Object.fromEntries((workbook.Workbook?.Names ?? []).map((n) => [n.Name, n.Ref]));
  const out: XlsxResult = { tables: [], formulas: [], sheetMeta: [], notices: [] };
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (sheet) readSheet(sheet, name, names, out);
  }
  if (zip.externalLinks.length > 0 || out.formulas.some((f) => /\[\d+\]/.test(f.text))) {
    out.notices.push(
      `External links found (${zip.externalLinks.length}); they were ignored and never followed.`,
    );
  }
  return out;
}
