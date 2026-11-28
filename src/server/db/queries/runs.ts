import "server-only";
import { eq } from "drizzle-orm";
import { NotFoundError } from "@/lib/errors";
import type { Db } from "../client";
import { runs } from "../schema";

/** Runs: one audit of one upload. Status moves queued → running → done | needs_domain (§9 #38) | failed. */
export type RunStatus = "queued" | "running" | "done" | "needs_domain" | "failed" | "expired";

export async function createRun(
  database: Db,
  uploadId: string,
  reservedUsd: number,
  domain?: string,
): Promise<string> {
  const [row] = await database
    .insert(runs)
    .values({ uploadId, reservedUsd: reservedUsd.toFixed(6), domain: domain ?? null })
    .returning({ id: runs.id });
  if (!row) throw new NotFoundError("run");
  return row.id;
}

export async function getRun(database: Db, id: string) {
  const [row] = await database.select().from(runs).where(eq(runs.id, id));
  if (!row) throw new NotFoundError("run");
  return row;
}

export async function updateRun(
  database: Db,
  id: string,
  patch: {
    status?: RunStatus;
    workflowRunId?: string;
    report?: unknown;
    costUsd?: number;
    reservedUsd?: number;
    domain?: string;
  },
): Promise<void> {
  const { costUsd, reservedUsd, ...rest } = patch;
  await database
    .update(runs)
    .set({
      ...rest,
      ...(costUsd === undefined ? {} : { costUsd: costUsd.toFixed(6) }),
      ...(reservedUsd === undefined ? {} : { reservedUsd: reservedUsd.toFixed(6) }),
    })
    .where(eq(runs.id, id));
}
