import "server-only";
import { sql } from "drizzle-orm";
import { QuotaError } from "@/lib/errors";
import type { Db } from "../db/client";
import { reserve, settle } from "../budget/budget";

/**
 * Per-visitor daily quotas (spec §5.7, AC-25): 5 audits a day. There is no passcode (§9 #9); the
 * `passcode_fails` column is unused, and so is the `questions` column since Ask was removed.
 * Each counter is one INSERT … ON CONFLICT … WHERE statement, so concurrent requests cannot overshoot.
 */
export const LIMITS = { audits: 5 } as const;
type Counter = keyof typeof LIMITS;

const COLUMN: Record<Counter, string> = {
  audits: "audits",
};

export const utcDay = (now: Date) => now.toISOString().slice(0, 10);

/** Adds one to a counter if it is under its limit; returns false when the limit is already reached. */
export async function bump(database: Db, visitor: string, counter: Counter, now: Date): Promise<boolean> {
  const column = sql.raw(COLUMN[counter]);
  const rows = await database.execute(
    sql`INSERT INTO quotas (visitor_hash, day, ${column}) VALUES (${visitor}, ${utcDay(now)}, 1)
        ON CONFLICT (visitor_hash, day) DO UPDATE SET ${column} = quotas.${column} + 1
        WHERE quotas.${column} < ${LIMITS[counter]}
        RETURNING ${column}`,
  );
  return rows.length > 0;
}

async function unbump(database: Db, visitor: string, counter: Counter, now: Date): Promise<void> {
  const column = sql.raw(COLUMN[counter]);
  await database.execute(
    sql`UPDATE quotas SET ${column} = GREATEST(${column} - 1, 0) WHERE visitor_hash = ${visitor} AND day = ${utcDay(now)}`,
  );
}

/**
 * Admits an audit: reserves its budget cap first, then takes one from the visitor's quota,
 * releasing the reservation if the quota is used up. Throws BudgetError or QuotaError.
 */
export interface Ticket {
  visitor: string;
  kind: Counter;
  capUsd: number;
  now: Date;
}

export async function admit(database: Db, { visitor, kind, capUsd, now }: Ticket): Promise<void> {
  await reserve(database, capUsd);
  if (!(await bump(database, visitor, kind, now))) {
    await settle(database, capUsd, 0);
    throw new QuotaError("You have used today's 5 audits. Samples still work.");
  }
}

/** Gives back an admission whose work never started (e.g. the run could not be queued). */
export async function readmit(database: Db, { visitor, kind, capUsd, now }: Ticket): Promise<void> {
  await settle(database, capUsd, 0);
  await unbump(database, visitor, kind, now);
}
