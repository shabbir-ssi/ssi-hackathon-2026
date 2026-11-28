import "server-only";
import { and, count, gt, lt, notInArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import { budget, runs, uploads } from "../schema";

const STALE_RESERVATION_MS = 15 * 60 * 1000;
const FINISHED = ["done", "needs_domain", "failed", "expired"];

/** A few small reads, so the free Supabase project counts as active (it pauses after a quiet week). */
export async function keepAlive(database: Db): Promise<void> {
  await database.execute(sql`SELECT 1`);
  await database.select({ n: count() }).from(uploads);
  await database.select({ spent: budget.spent }).from(budget);
}

/** Deletes uploads past their expiry; cubes, runs, steps, findings, questions and answers cascade. */
export async function deleteExpired(database: Db, now: Date): Promise<{ deleted: number; kept: number }> {
  const removed = await database
    .delete(uploads)
    .where(lt(uploads.expiresAt, now))
    .returning({ id: uploads.id });
  const [remaining] = await database.select({ n: count() }).from(uploads);
  return { deleted: removed.length, kept: remaining?.n ?? 0 };
}

/**
 * Releases reservations held longer than 15 minutes (a crashed run never settles), then recomputes the
 * budget's reserved total from the runs still holding one. Question reservations last seconds, so any left
 * at this point are stale and dropped by the recompute.
 */
export async function releaseStaleReservations(database: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_RESERVATION_MS);
  return database.transaction(async (tx) => {
    const stale = await tx
      .update(runs)
      .set({ status: "expired", reservedUsd: "0" })
      .where(and(gt(runs.reservedUsd, "0"), lt(runs.createdAt, cutoff), notInArray(runs.status, FINISHED)))
      .returning({ id: runs.id });
    await tx.execute(
      sql`UPDATE budget SET reserved = (SELECT COALESCE(SUM(reserved_usd), 0) FROM runs WHERE reserved_usd > 0) WHERE id = 1`,
    );
    return stale.length;
  });
}

/** Database size in bytes: new uploads are refused above 450 MB of the free plan's 500 MB. */
export async function databaseBytes(database: Db): Promise<number> {
  const [row] = await database.execute<{ bytes: string }>(
    sql`SELECT pg_database_size(current_database()) AS bytes`,
  );
  return Number(row?.bytes ?? 0);
}
