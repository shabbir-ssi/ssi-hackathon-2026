import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { BudgetError, QuotaError } from "@/lib/errors";
import type { Db } from "../db/client";
import { resetTables, testDb } from "../db/test-db";
import { admit, LIMITS } from "../guards/quotas";
import { dbGate } from "../system1/run-state";
import { addS1Spend, budgetState, isMissingColumn, reserve, S1_STOP_DEFAULT, s1Open, settle } from "./budget";
import { CAPS } from "./run-budget";

/** T-15 (AC-15) and T-25 (AC-25, quota and cap parts): the stop and quotas hold under concurrency. */
let database: Db;
const now = new Date("2026-11-27T10:00:00Z");

beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => resetTables(database));

async function setSpent(spent: number): Promise<void> {
  await database.execute(`UPDATE budget SET spent = ${spent}, reserved = 0 WHERE id = 1` as never);
}

describe("global spend stop", () => {
  it("refuses when spend is at the stop", async () => {
    await setSpent(24);
    await expect(reserve(database, CAPS.question)).rejects.toBeInstanceOf(BudgetError);
  });

  it("admits exactly as many of 20 concurrent audits as fit under the stop", async () => {
    await setSpent(22);
    const { stopAt } = await budgetState(database);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => reserve(database, CAPS.audit)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(
      Math.floor((stopAt - 22) / CAPS.audit),
    );
    const state = await budgetState(database);
    expect(state.spent + state.reserved).toBeLessThanOrEqual(state.stopAt);
  });

  it("settles to the real cost and releases the rest", async () => {
    await reserve(database, CAPS.audit);
    await settle(database, CAPS.audit, 0.0812);
    expect(await budgetState(database)).toMatchObject({ spent: 0.0812, reserved: 0 });
  });
});

describe("System 1 stop (AC-37)", () => {
  it("adds Jev's cost to s1_spent and says when the $2.00 stop is reached", async () => {
    expect(await s1Open(database)).toBe(true);
    expect(await addS1Spend(database, 0.000017)).toBe(true);
    expect((await budgetState(database)).s1Spent).toBeCloseTo(0.000017, 6);
    await database.execute(`UPDATE budget SET s1_spent = 1.999990 WHERE id = 1` as never);
    expect(await addS1Spend(database, 0.00001)).toBe(false);
    const state = await budgetState(database);
    expect(state).toMatchObject({ s1Spent: 2, s1StopAt: 2 });
    expect(await s1Open(database)).toBe(false);
  });

  it("keeps the stop current within a run: read once, then updated by each addition", async () => {
    const gate = dbGate(database);
    expect(await gate.open()).toBe(true);
    await database.execute(`UPDATE budget SET s1_spent = 2 WHERE id = 1` as never);
    expect(await gate.add(0.00001)).toBe(false);
    expect(await gate.open()).toBe(false);
  });
});

describe("daily quotas", () => {
  it("allows 5 audits a day, even when requested concurrently", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () =>
        admit(database, { visitor: "visitor-a", kind: "audits", capUsd: CAPS.audit, now }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(LIMITS.audits);
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(refused.every((r) => r.reason instanceof QuotaError)).toBe(true);
    // Refused admissions released their reservations.
    expect((await budgetState(database)).reserved).toBeCloseTo(LIMITS.audits * CAPS.audit, 6);
  });

  it("counts each visitor separately", async () => {
    await admit(database, { visitor: "visitor-a", kind: "questions", capUsd: CAPS.question, now });
    await expect(
      admit(database, { visitor: "visitor-b", kind: "questions", capUsd: CAPS.question, now }),
    ).resolves.toBeUndefined();
  });
});

describe("a database without the System 1 columns (migration 0002 not yet applied)", () => {
  const missing = Object.assign(new Error("query failed"), {
    cause: Object.assign(new Error('column "s1_spent" does not exist'), { code: "42703" }),
  });
  /** Fails every statement that names an `s1_` column, as such a database does. */
  const legacy = {
    execute: async (query: unknown) => {
      if (JSON.stringify(query).includes("s1_")) throw missing;
      return [{ spent: "3.5", reserved: "1", stop_at: "24" }];
    },
  } as unknown as Db;

  it("reads System 1 as $0 spent against a $2 stop, and keeps the rest of the row", async () => {
    expect(isMissingColumn(missing)).toBe(true);
    expect(isMissingColumn(new Error("other"))).toBe(false);
    expect(await budgetState(legacy)).toEqual({
      spent: 3.5,
      reserved: 1,
      stopAt: 24,
      s1Spent: 0,
      s1StopAt: S1_STOP_DEFAULT,
    });
    expect(await s1Open(legacy)).toBe(true);
    expect(await addS1Spend(legacy, 0.01)).toBe(true);
  });

  it("still throws any other database error", async () => {
    const broken = { execute: async () => Promise.reject(new Error("connection refused")) } as unknown as Db;
    await expect(budgetState(broken)).rejects.toThrow("connection refused");
    await expect(addS1Spend(broken, 0.01)).rejects.toThrow("connection refused");
  });
});
