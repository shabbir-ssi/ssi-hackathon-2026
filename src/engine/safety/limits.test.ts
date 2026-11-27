import { describe, expect, it } from "vitest";
import { TooLargeError } from "@/lib/errors";
import { buildTable } from "../dataset/build-table";
import { decodeDataset, encodeDataset } from "../dataset/codec";
import type { Dataset } from "../dataset/types";
import { assertCompressedSize, assertDatasetLimits, assertSheetCount, LIMITS } from "./limits";

function dataset(rows: number, columns: number): Dataset {
  const headers = Array.from({ length: columns }, (_, i) => `c${i}`);
  const table = buildTable({
    id: "t",
    origin: "t.csv",
    headers,
    rows: Array.from({ length: rows }, (_, r) => headers.map(() => r)),
    locator: { kind: "line", headerLine: 1 },
  });
  return { sha256: "", format: "csv", tables: [table] };
}

describe("limits (T-4, engine part)", () => {
  it("refuses more than 100,000 rows and names the limit", () => {
    expect(() => assertDatasetLimits(dataset(LIMITS.rows + 1, 1))).toThrow(/100,000/);
    expect(() => assertDatasetLimits(dataset(LIMITS.rows, 1))).not.toThrow();
  });

  it("refuses more than 500 columns", () => {
    expect(() => assertDatasetLimits(dataset(1, 501))).toThrow(/500/);
  });

  it("refuses more than 50 sheets and more than 3 MB compressed", () => {
    expect(() => assertSheetCount(51)).toThrow(TooLargeError);
    expect(() => assertCompressedSize(LIMITS.compressedBytes + 1)).toThrow(/3 MB/);
  });

  it("round-trips a dataset and recomputes the hash on the server, ignoring the client's", async () => {
    const original = { ...dataset(3, 2), sha256: "f".repeat(64) };
    const { base64 } = await encodeDataset(original);
    const { dataset: decoded } = await decodeDataset(base64);
    expect(decoded.tables).toEqual(original.tables);
    expect(decoded.sha256).not.toBe("f".repeat(64));
    expect(decoded.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses data that does not match the dataset format", async () => {
    const bad = btoa(
      String.fromCharCode(
        ...new Uint8Array(
          await new Response(
            new Blob(['{"tables":[]}']).stream().pipeThrough(new CompressionStream("gzip")),
          ).arrayBuffer(),
        ),
      ),
    );
    await expect(decodeDataset(bad)).rejects.toThrow(/dataset format/);
  });
});
