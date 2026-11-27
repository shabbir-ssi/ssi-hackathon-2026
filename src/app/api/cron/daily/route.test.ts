import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { answers, budget, cubes, findings, questions, runs, steps, uploads } from "@/server/db/schema";
import { one, resetTables, testDb } from "@/server/db/test-db";
import { GET } from "./route";

const SECRET = "test-cron-secret-0123456789";
let database: Db;

beforeAll(async () => {
  database = await testDb();
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "postgres://localhost:5432/two_key_test";
  process.env.CRON_SECRET = SECRET;
});

beforeEach(() => resetTables(database));

async function seedUpload(sha256: string, expiresAt: Date): Promise<string> {
  const upload = one(
    await database
      .insert(uploads)
      .values({ fileName: "f.csv", sha256, format: "csv", datasetGz: Buffer.from("x"), expiresAt })
      .returning({ id: uploads.id }),
  );
  const uploadId = upload.id;
  const run = one(
    await database.insert(runs).values({ uploadId, status: "done" }).returning({ id: runs.id }),
  );
  await database.insert(steps).values({ runId: run.id, agent: "profiler", event: { id: `e-${sha256}` } });
  await database.insert(findings).values({
    runId: run.id,
    kind: "k",
    tool: "key_uniqueness",
    severity: "high",
    status: "proven",
    evidence: {},
    provenance: [],
  });
  await database
    .insert(cubes)
    .values({ uploadId, tableName: "t", definition: {}, cellsGz: Buffer.from("y"), cellCount: 1 });
  const question = one(
    await database
      .insert(questions)
      .values({ uploadId, normalized: "q", visitorHash: "v" })
      .returning({ id: questions.id }),
  );
  await database
    .insert(answers)
    .values({ questionId: question.id, result: {}, verifiedBy: "two_keys", interpretation: {} });
  return uploadId;
}

const call = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/daily", { headers: authorization ? { authorization } : {} }));

describe("GET /api/cron/daily (T-26)", () => {
  it("deletes expired uploads with everything linked to them and leaves the budget alone", async () => {
    await database.update(budget).set({ spent: "3.5" }).where(eq(budget.id, 1));
    const old = await seedUpload("old", new Date(Date.now() - 60_000));
    const fresh = await seedUpload("fresh", new Date(Date.now() + 3_600_000));

    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: 1, kept: 1 });
    for (const table of [runs, cubes, questions]) {
      const left = await database.select().from(table).where(eq(table.uploadId, old));
      expect(left).toHaveLength(0);
    }
    const remaining = await database.execute(
      sql`SELECT (SELECT count(*) FROM steps)::int AS s, (SELECT count(*) FROM findings)::int AS f, (SELECT count(*) FROM answers)::int AS a`,
    );
    expect(remaining[0]).toEqual({ s: 1, f: 1, a: 1 });
    expect(await database.select().from(uploads).where(eq(uploads.id, fresh))).toHaveLength(1);
    const row = one(await database.select().from(budget));
    expect(Number(row.spent)).toBe(3.5);
  });

  it("releases reservations held longer than 15 minutes", async () => {
    const uploadId = await seedUpload("held", new Date(Date.now() + 3_600_000));
    const longAgo = new Date(Date.now() - 20 * 60_000);
    await database
      .insert(runs)
      .values({ uploadId, status: "running", reservedUsd: "0.5", createdAt: longAgo });
    await database.update(budget).set({ reserved: "0.5" }).where(eq(budget.id, 1));

    expect((await call(`Bearer ${SECRET}`)).status).toBe(200);

    const row = one(await database.select().from(budget));
    expect(Number(row.reserved)).toBe(0);
  });

  it("refuses a call without the cron secret", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong-secret-of-same-len")).status).toBe(401);
  });
});
