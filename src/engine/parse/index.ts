import { datasetHash } from "../dataset/codec";
import type { Dataset, Format, Table } from "../dataset/types";
import { applyMasking } from "../mask/mask";
import { assertDatasetLimits } from "../safety/limits";
import { detectFormat } from "../safety/signature";
import { parseCsv } from "./csv";
import { parseJson } from "./json";
import { parseXlsx } from "./xlsx";
import { parseXml } from "./xml";

/** Any supported file → a masked, limit-checked canonical dataset. Runs in the browser and on the server. */
function baseName(fileName: string): string {
  const name = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  return name.slice(0, 120) || "data";
}

function parseByFormat(format: Format, bytes: Uint8Array, name: string): Omit<Dataset, "sha256" | "format"> {
  if (format === "xlsx") return parseXlsx(bytes);
  const text = new TextDecoder("utf-8").decode(bytes);
  const tables: Table[] =
    format === "csv"
      ? parseCsv(text, name)
      : format === "json"
        ? parseJson(text, name)
        : parseXml(text, name);
  return { tables };
}

export async function parseFile(bytes: Uint8Array, fileName: string): Promise<Dataset> {
  const format = detectFormat(bytes, fileName);
  const parts = parseByFormat(format, bytes, baseName(fileName));
  const dataset = applyMasking({ sha256: "", format, ...parts });
  assertDatasetLimits(dataset);
  return { ...dataset, sha256: await datasetHash(dataset) };
}
