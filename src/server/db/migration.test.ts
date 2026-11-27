import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { one, resetTables, testDb } from "./test-db";

let database: Db;

beforeAll(async () => {
  database = await testDb();
  await resetTables(database);
});

describe("first migration", () => {
  it("enables Row Level Security on every table and adds no public policy", async () => {
    const tables = await database.execute<{ name: string; rls: boolean }>(
      sql`SELECT relname AS name, relrowsecurity AS rls FROM pg_class
          WHERE relnamespace = 'public'::regnamespace AND relkind = 'r'`,
    );
    expect(tables.map((t) => t.name).sort()).toEqual([
      "answers",
      "budget",
      "cubes",
      "findings",
      "questions",
      "quotas",
      "runs",
      "steps",
      "uploads",
    ]);
    expect(tables.every((t) => t.rls)).toBe(true);
    const policies = await database.execute(sql`SELECT 1 FROM pg_policies WHERE schemaname = 'public'`);
    expect(policies).toHaveLength(0);
  });

  it("seeds one budget row with a $24 stop", async () => {
    const rows = await database.execute<{ id: number; stop_at: string }>(sql`SELECT id, stop_at FROM budget`);
    expect(rows).toHaveLength(1);
    expect(Number(one(rows).stop_at)).toBe(24);
  });

  it("refuses spend past the stop and a second budget row", async () => {
    await expect(database.execute(sql`UPDATE budget SET spent = 24.01 WHERE id = 1`)).rejects.toThrow();
    await expect(database.execute(sql`INSERT INTO budget (id, stop_at) VALUES (2, 24)`)).rejects.toThrow();
  });
});
