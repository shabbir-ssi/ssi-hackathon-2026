import { ValidationError } from "@/lib/errors";
import type { Format } from "../dataset/types";

const EXTENSIONS: Record<string, Format> = { csv: "csv", xlsx: "xlsx", json: "json", xml: "xml" };
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0];

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  return magic.every((b, i) => bytes[i] === b);
}

function sniffText(bytes: Uint8Array): Format {
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(0, 2048))
    .replace(/^﻿/, "")
    .trimStart();
  if (head.startsWith("<")) return "xml";
  if (head.startsWith("{") || head.startsWith("[")) return "json";
  return "csv";
}

function sniff(bytes: Uint8Array): Format | "legacy" {
  if (startsWith(bytes, ZIP)) return "xlsx";
  if (startsWith(bytes, OLE)) return "legacy";
  return sniffText(bytes);
}

/** The file's real format, checked against its extension. Disguised or unsupported files are refused. */
export function detectFormat(bytes: Uint8Array, fileName: string): Format {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (ext === "xlsm" || ext === "xlsb" || ext === "xls") {
    throw new ValidationError(
      `.${ext} files are not supported (macros or legacy format). Save as .xlsx.`,
      {},
      "invalid_dataset",
    );
  }
  const declared = EXTENSIONS[ext];
  if (!declared)
    throw new ValidationError("Supported files: CSV, XLSX, JSON and XML.", {}, "invalid_dataset");
  const actual = sniff(bytes);
  if (actual !== declared) {
    throw new ValidationError(
      `This file says it is .${ext} but its contents are not. Refused for safety.`,
      {},
      "invalid_dataset",
    );
  }
  return declared;
}
