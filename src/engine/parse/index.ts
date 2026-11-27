import { datasetHash } from "../dataset/codec";
import type { Dataset } from "../dataset/types";
import { applyMasking } from "../mask/mask";
import { assertDatasetLimits } from "../safety/limits";
import { detectFormat } from "../safety/signature";
import { parseCsv } from "./csv";

/** A CSV file → a masked, limit-checked canonical dataset. Runs in the browser and on the server. */
function baseName(fileName: string): string {
  const name = fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  return name.slice(0, 120) || "data";
}

export async function parseFile(bytes: Uint8Array, fileName: string): Promise<Dataset> {
  const format = detectFormat(bytes, fileName);
  const tables = parseCsv(new TextDecoder("utf-8").decode(bytes), baseName(fileName));
  const dataset = applyMasking({ sha256: "", format, tables });
  assertDatasetLimits(dataset);
  return { ...dataset, sha256: await datasetHash(dataset) };
}
