import { z } from "zod";
import { StorageFullError, ValidationError } from "@/lib/errors";
import { decodeDataset } from "@/engine/dataset/codec";
import { FORMATS } from "@/engine/dataset/types";
import { LIMITS } from "@/engine/safety/limits";
import { CSV_ONLY_MESSAGE } from "@/engine/safety/signature";
import { db } from "@/server/db/client";
import { databaseBytes } from "@/server/db/queries/maintenance";
import { findUploadBySha, insertUpload, latestFinishedRun } from "@/server/db/queries/uploads";
import { handle, readBody, visitor } from "@/server/session/http";

/**
 * POST /api/uploads: stores the browser-parsed dataset. The server decompresses it under a size cap,
 * re-validates schema and limits and computes its own sha256 (any client hash is ignored). The same dataset
 * uploaded again returns the stored audit with zero model calls (AC-16).
 */
export const maxDuration = 30;

const bodySchema = z.strictObject({
  fileName: z.string().min(1).max(300),
  format: z.string().min(1).max(20),
  datasetGz: z.string().min(1),
});

/** Only CSV may be uploaded (spec §9 #10): any other format is refused before the data is read. */
function assertCsv(format: string): void {
  if (!(FORMATS as readonly string[]).includes(format)) {
    throw new ValidationError(CSV_ONLY_MESSAGE, {}, "invalid_dataset");
  }
}

export async function POST(request: Request): Promise<Response> {
  return handle("uploads", async () => {
    visitor(request);
    const body = await readBody(request, bodySchema);
    assertCsv(body.format);
    const { dataset, gz } = await decodeDataset(body.datasetGz);
    const database = db();
    const known = await findUploadBySha(database, dataset.sha256);
    if (!known && (await databaseBytes(database)) > LIMITS.databaseRefuseBytes) throw new StorageFullError();
    const { id, reused } = await insertUpload(database, {
      fileName: body.fileName,
      sha256: dataset.sha256,
      format: dataset.format,
      gz,
    });
    const previous = reused ? await latestFinishedRun(database, id) : undefined;
    return Response.json({
      uploadId: id,
      reused: Boolean(previous),
      ...(previous ? { runId: previous.id } : {}),
    });
  });
}
