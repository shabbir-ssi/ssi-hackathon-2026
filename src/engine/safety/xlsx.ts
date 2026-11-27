import { TooLargeError, ValidationError } from "@/lib/errors";
import { LIMITS } from "./limits";

/**
 * Reads the zip central directory of an .xlsx before any parser touches it: refuses zip bombs and macro
 * workbooks, and lists external links (which are never followed, only reported).
 */
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const ZIP64_MARKER = 0xffffffff;

export interface ZipInspection {
  entries: number;
  expandedBytes: number;
  externalLinks: string[];
}

function findEocd(view: DataView): number {
  const start = Math.max(0, view.byteLength - 65_557);
  for (let i = view.byteLength - 22; i >= start; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) return i;
  }
  throw new ValidationError("This .xlsx file is damaged (no zip directory).", {}, "invalid_dataset");
}

function readEntries(view: DataView, bytes: Uint8Array): { names: string[]; expanded: number } {
  const eocd = findEocd(view);
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const names: string[] = [];
  let expanded = 0;
  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > view.byteLength || view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
      throw new ValidationError("This .xlsx file is damaged (bad zip entry).", {}, "invalid_dataset");
    }
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extra = view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    expanded += size === ZIP64_MARKER ? Number.POSITIVE_INFINITY : size;
    names.push(new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength)));
    offset += 46 + nameLength + extra;
  }
  return { names, expanded };
}

export function inspectXlsx(bytes: Uint8Array): ZipInspection {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { names, expanded } = readEntries(view, bytes);
  if (names.length > LIMITS.xlsxEntries || expanded > LIMITS.xlsxExpandedBytes) {
    throw new TooLargeError("This workbook expands to more than 50 MB or 1,000 parts; refused for safety.", {
      limit: "50 MB expanded",
    });
  }
  if (names.some((n) => /vbaProject\.bin$/i.test(n))) {
    throw new ValidationError(
      "Workbooks with macros are refused. Save a copy without macros as .xlsx.",
      {},
      "invalid_dataset",
    );
  }
  return {
    entries: names.length,
    expandedBytes: expanded,
    externalLinks: names.filter((n) => n.startsWith("xl/externalLinks/")),
  };
}
