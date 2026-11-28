import "server-only";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import { runs, uploads } from "../schema";

/**
 * The most recent audits by anyone (owner decision: no per-visitor split, there is no sign-in). Uploaded
 * files only (not the pre-run samples), within the 72-hour retention, newest first. File name, status,
 * domain, cost and time only — never data.
 */
export interface RecentRunRow {
  runId: string;
  fileName: string;
  status: string;
  domain: string | null;
  costUsd: number;
  createdAt: Date;
}

export async function listRecentRuns(database: Db, limit = 30): Promise<RecentRunRow[]> {
  const rows = await database
    .select({
      runId: runs.id,
      fileName: uploads.fileName,
      status: runs.status,
      domain: runs.domain,
      costUsd: runs.costUsd,
      createdAt: runs.createdAt,
    })
    .from(runs)
    .innerJoin(uploads, eq(runs.uploadId, uploads.id))
    .where(and(isNull(uploads.sampleId), gt(uploads.expiresAt, sql`now()`)))
    .orderBy(desc(runs.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, costUsd: Number(r.costUsd ?? 0) }));
}
