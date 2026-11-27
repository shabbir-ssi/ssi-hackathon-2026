import "server-only";
import { sql } from "drizzle-orm";
import { BudgetError } from "@/lib/errors";
import type { Db } from "../db/client";

/**
 * The global spend stop (spec §5.4, AC-15). Reserving and settling are single UPDATE statements on the one
 * budget row, so concurrent requests serialise on its row lock and spend can never pass `stop_at`.
 */
const money = (usd: number) => usd.toFixed(6);

/** Reserves `capUsd` or throws BudgetError when it would cross the stop. */
export async function reserve(database: Db, capUsd: number): Promise<void> {
  const rows = await database.execute(
    sql`UPDATE budget SET reserved = reserved + ${money(capUsd)}::numeric
        WHERE id = 1 AND spent + reserved + ${money(capUsd)}::numeric <= stop_at
        RETURNING id`,
  );
  if (rows.length === 0) throw new BudgetError();
}

/** Moves the real cost from reserved to spent and releases the rest of the reservation. */
export async function settle(database: Db, reservedUsd: number, actualUsd: number): Promise<void> {
  const actual = Math.min(Math.max(actualUsd, 0), reservedUsd);
  await database.execute(
    sql`UPDATE budget SET reserved = GREATEST(reserved - ${money(reservedUsd)}::numeric, 0),
                          spent = spent + ${money(actual)}::numeric
        WHERE id = 1`,
  );
}

export interface BudgetState {
  spent: number;
  reserved: number;
  stopAt: number;
}

export async function budgetState(database: Db): Promise<BudgetState> {
  const [row] = await database.execute<{ spent: string; reserved: string; stop_at: string }>(
    sql`SELECT spent, reserved, stop_at FROM budget WHERE id = 1`,
  );
  return {
    spent: Number(row?.spent ?? 0),
    reserved: Number(row?.reserved ?? 0),
    stopAt: Number(row?.stop_at ?? 0),
  };
}
