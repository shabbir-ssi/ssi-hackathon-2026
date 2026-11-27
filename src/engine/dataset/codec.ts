import { AppError, ValidationError } from "@/lib/errors";
import { stableHash } from "@/lib/ids";
import { assertCompressedSize, assertDatasetLimits, LIMITS } from "../safety/limits";
import { parseSafeJson } from "../safety/json";
import { datasetSchema } from "./schema";
import type { Dataset } from "./types";

/** Gzip + base64 transport for datasets (browser → server), using Web Streams available in both. */

async function drain(reader: ReadableStreamDefaultReader<Uint8Array>, cap: number): Promise<Uint8Array[]> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return chunks;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      throw new ValidationError(
        "The uploaded data expands beyond the safe size; refused.",
        {},
        "invalid_dataset",
      );
    }
    chunks.push(value);
  }
}

async function pipe(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
  cap: number,
): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream().pipeThrough(stream).getReader();
  let chunks: Uint8Array[];
  try {
    chunks = await drain(reader, cap);
  } catch (error) {
    if (error instanceof AppError) throw error;
    // A corrupt or non-gzip payload makes the stream itself fail: that is bad input, not a server error.
    throw new ValidationError("The uploaded data is not valid compressed data.", {}, "invalid_dataset");
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The dataset's identity: a hash of its content (the client's own `sha256` field is ignored). */
export function datasetHash(dataset: Dataset): Promise<string> {
  const { sha256: _ignored, ...content } = dataset;
  return stableHash(content);
}

export async function encodeDataset(dataset: Dataset): Promise<{ base64: string; bytes: number }> {
  const gz = await gzipJson(dataset);
  assertCompressedSize(gz.byteLength);
  return { base64: toBase64(gz), bytes: gz.byteLength };
}

/** Gzip any JSON value (cube cells, stored results). */
export function gzipJson(value: unknown): Promise<Uint8Array> {
  return pipe(
    new TextEncoder().encode(JSON.stringify(value)),
    new CompressionStream("gzip"),
    LIMITS.decompressedBytes,
  );
}

/** Size-capped gunzip of a JSON value written by `gzipJson`, parsed safely. */
export async function gunzipJson(gz: Uint8Array): Promise<unknown> {
  const json = await pipe(gz, new DecompressionStream("gzip"), LIMITS.decompressedBytes);
  return parseSafeJson(new TextDecoder().decode(json));
}

/** Size-capped decompression, schema re-validation, limits, and a server-computed hash. */
export async function decodeGz(gz: Uint8Array): Promise<Dataset> {
  assertCompressedSize(gz.byteLength);
  const parsed = datasetSchema.safeParse(await gunzipJson(gz));
  if (!parsed.success) {
    throw new ValidationError("The uploaded data does not match the dataset format.", {}, "invalid_dataset");
  }
  assertDatasetLimits(parsed.data);
  return { ...parsed.data, sha256: await datasetHash(parsed.data) };
}

/** Server side: the browser's base64 upload decoded and re-validated; any client hash is ignored. */
export async function decodeDataset(base64: string): Promise<{ dataset: Dataset; gz: Uint8Array }> {
  let gz: Uint8Array;
  try {
    gz = fromBase64(base64);
  } catch {
    throw new ValidationError("The uploaded data is not valid base64.", {}, "invalid_dataset");
  }
  return { dataset: await decodeGz(gz), gz };
}
