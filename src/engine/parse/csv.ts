import Papa from "papaparse";
import { ValidationError } from "@/lib/errors";
import { buildTable } from "../dataset/build-table";
import type { Table } from "../dataset/types";

/** CSV: the first non-empty line is the header; line numbers are kept for provenance. */
export function parseCsv(text: string, name: string): Table[] {
  const result = Papa.parse<string[]>(text.replace(/^﻿/, ""), { header: false, skipEmptyLines: "greedy" });
  const [headers, ...rows] = result.data;
  if (!headers || headers.length === 0) {
    throw new ValidationError("The CSV file has no header row.", {}, "invalid_dataset");
  }
  return [
    buildTable({ id: name, origin: `${name}.csv`, headers, rows, locator: { kind: "line", headerLine: 1 } }),
  ];
}
