import "server-only";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb, type Db } from "./client";

/**
 * A migrated database for tests. Refuses anything that is not clearly a local or test database, because it
 * drops and recreates the schema.
 */
const DEFAULT_URL = "postgres://localhost:5432/two_key_test";

function assertSafe(url: string): void {
  const { hostname, pathname } = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
  if (!local && !pathname.includes("test")) {
    throw new Error("TEST_DATABASE_URL must point at a local or *test* database; refusing to reset it.");
  }
}

let ready: Promise<Db> | undefined;

async function prepare(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL || DEFAULT_URL;
  assertSafe(url);
  const database = createDb(url);
  await database.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
  await database.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await database.execute(sql`CREATE SCHEMA public`);
  await migrate(database, { migrationsFolder: "drizzle" });
  return database;
}

export function testDb(): Promise<Db> {
  ready ??= prepare();
  return ready;
}

/** Empties every table and restores the seeded budget row. */
export async function resetTables(database: Db): Promise<void> {
  await database.execute(
    sql`TRUNCATE uploads, cubes, runs, steps, findings, questions, answers, quotas CASCADE`,
  );
  await database.execute(
    sql`UPDATE budget SET spent = 0, reserved = 0, stop_at = 24, s1_spent = 0, s1_stop_at = 2 WHERE id = 1`,
  );
}

/** The single row a test expects; fails the test clearly when it is missing. */
export function one<T>(rows: readonly T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error("Expected a row, got none.");
  return row;
}
