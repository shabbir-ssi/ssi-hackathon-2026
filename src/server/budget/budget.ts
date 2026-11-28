import "server-only";
import { sql } from "drizzle-orm";
import { BudgetError } from "@/lib/errors";
import { log } from "@/lib/log";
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
  s1Spent: number;
  s1StopAt: number;
}

const EMPTY_ROW = { spent: "0", reserved: "0", stop_at: "0", s1_spent: "0", s1_stop_at: "0" };

/** System 1's stop as the System 1 migration seeds it, used while a database lacks the `s1_` columns. */
export const S1_STOP_DEFAULT = 2;
const UNDEFINED_COLUMN = "42703";

/** True when Postgres says a column does not exist (the driver's error, or one wrapping it as `cause`). */
export function isMissingColumn(error: unknown): boolean {
  for (let e: unknown = error; e !== null && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === UNDEFINED_COLUMN) return true;
  }
  return false;
}

/**
 * A database where the System 1 migration (`drizzle/0002_system1_budget.sql`) has not run yet has no `s1_`
 * columns. Reads then count System 1 as $0 spent against its $2 stop, with a warning, instead of failing.
 */
function warnMissing(where: string): void {
  log("warn", "budget.s1_columns_missing", { where, s1Spent: 0, s1StopAt: S1_STOP_DEFAULT });
}

async function readRow(database: Db): Promise<typeof EMPTY_ROW> {
  try {
    const [row = EMPTY_ROW] = await database.execute<typeof EMPTY_ROW>(
      sql`SELECT spent, reserved, stop_at, s1_spent, s1_stop_at FROM budget WHERE id = 1`,
    );
    return row;
  } catch (error) {
    if (!isMissingColumn(error)) throw error;
    warnMissing("budgetState");
    const [row] = await database.execute<Pick<typeof EMPTY_ROW, "spent" | "reserved" | "stop_at">>(
      sql`SELECT spent, reserved, stop_at FROM budget WHERE id = 1`,
    );
    return { ...EMPTY_ROW, ...row, s1_stop_at: String(S1_STOP_DEFAULT) };
  }
}

export async function budgetState(database: Db): Promise<BudgetState> {
  const row = await readRow(database);
  return {
    spent: Number(row.spent),
    reserved: Number(row.reserved),
    stopAt: Number(row.stop_at),
    s1Spent: Number(row.s1_spent),
    s1StopAt: Number(row.s1_stop_at),
  };
}

/**
 * System 1's stop (spec §5.10.6). Jev's cost is known only after a reply, so the stop is checked before a
 * request and moved after it: `addS1Spend` adds a request's cost in one statement and says whether System 1
 * is still under `s1_stop_at`. The cost also reaches `spent` through the run's own settlement.
 */
export async function s1Open(database: Db): Promise<boolean> {
  const state = await budgetState(database);
  return state.s1Spent < state.s1StopAt;
}

export async function addS1Spend(database: Db, usd: number): Promise<boolean> {
  try {
    const [row] = await database.execute<{ open: boolean }>(
      sql`UPDATE budget SET s1_spent = s1_spent + ${money(Math.max(usd, 0))}::numeric
          WHERE id = 1
          RETURNING s1_spent < s1_stop_at AS open`,
    );
    return row?.open ?? false;
  } catch (error) {
    // Without the columns the spend cannot be kept here; the run's own budget still counts it.
    if (!isMissingColumn(error)) throw error;
    warnMissing("addS1Spend");
    return true;
  }
}
