import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { NotFoundError } from "@/lib/errors";
import { decodeGz } from "@/engine/dataset/codec";
import type { Dataset } from "@/engine/dataset/types";
import type { Db } from "../client";
import { runs, uploads } from "../schema";

/** Uploads: one row per distinct dataset (unique server-computed sha256), deleted after 72 hours. */
export interface NewUpload {
  fileName: string;
  sha256: string;
  format: string;
  gz: Uint8Array;
  sampleId?: string;
}

export async function findUploadBySha(database: Db, sha256: string) {
  const [row] = await database.select({ id: uploads.id }).from(uploads).where(eq(uploads.sha256, sha256));
  return row;
}

/** Inserts the upload, or returns the existing row's id when the same dataset is already stored. */
export async function insertUpload(
  database: Db,
  upload: NewUpload,
): Promise<{ id: string; reused: boolean }> {
  const [row] = await database
    .insert(uploads)
    .values({
      fileName: upload.fileName.slice(0, 200),
      sha256: upload.sha256,
      format: upload.format,
      datasetGz: Buffer.from(upload.gz),
      sampleId: upload.sampleId ?? null,
    })
    .onConflictDoNothing({ target: uploads.sha256 })
    .returning({ id: uploads.id });
  if (row) return { id: row.id, reused: false };
  const existing = await findUploadBySha(database, upload.sha256);
  if (!existing) throw new NotFoundError("upload");
  return { id: existing.id, reused: true };
}

export async function getUpload(database: Db, id: string) {
  const [row] = await database.select().from(uploads).where(eq(uploads.id, id));
  if (!row) throw new NotFoundError("upload");
  return row;
}

export async function loadDataset(database: Db, uploadId: string): Promise<Dataset> {
  const row = await getUpload(database, uploadId);
  return decodeGz(new Uint8Array(row.datasetGz));
}

export async function setUploadDetails(
  database: Db,
  uploadId: string,
  details: { domain?: string; domainConfidence?: number; dataCard?: unknown },
): Promise<void> {
  await database.update(uploads).set(details).where(eq(uploads.id, uploadId));
}

/**
 * The latest finished audit of an upload, if any: reused for a repeat upload with zero model calls (AC-16).
 * A run that stopped to ask the domain counts too, so a repeat upload shows the same question at no cost.
 */
export async function latestFinishedRun(database: Db, uploadId: string) {
  const [row] = await database
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.uploadId, uploadId), inArray(runs.status, ["done", "needs_domain"])))
    .orderBy(desc(runs.createdAt))
    .limit(1);
  return row;
}
