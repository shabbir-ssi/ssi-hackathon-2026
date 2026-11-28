import { ValidationError } from "@/lib/errors";
import type { Format } from "../dataset/types";

/** Only CSV files may be uploaded (spec §9 #10). Shown in the browser and returned by the server. */
export const CSV_ONLY_MESSAGE = "Only CSV files are supported. Save your sheet as CSV and try again.";

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0];

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  return magic.every((b, i) => bytes[i] === b);
}

/** True when the file name ends in `.csv` (any case). */
export function isCsvFileName(fileName: string): boolean {
  return fileName.toLowerCase().endsWith(".csv");
}

/** Workbooks (zip or legacy OLE), markup and JSON are not CSV, whatever the file is called. */
function looksLikeCsv(bytes: Uint8Array): boolean {
  if (startsWith(bytes, ZIP) || startsWith(bytes, OLE)) return false;
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 2048))
    .replace(/^﻿/, "")
    .trimStart();
  return !head.startsWith("<") && !head.startsWith("{") && !head.startsWith("[");
}

/** The file must be called .csv and its contents must be text, not a disguised workbook or document. */
export function detectFormat(bytes: Uint8Array, fileName: string): Format {
  if (!isCsvFileName(fileName)) throw new ValidationError(CSV_ONLY_MESSAGE, {}, "invalid_dataset");
  if (!looksLikeCsv(bytes)) {
    throw new ValidationError(
      "This file says it is .csv but its contents are not. Refused for safety.",
      {},
      "invalid_dataset",
    );
  }
  return "csv";
}
