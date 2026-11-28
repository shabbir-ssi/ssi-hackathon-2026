import { sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { resetTables, testDb } from "../test-db";
import { listRecentRuns } from "./recent";
import { createRun, updateRun } from "./runs";
import { insertUpload } from "./uploads";

let database: Db;
beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => resetTables(database));

const upload = (fileName: string, sha256: string, sampleId?: string) =>
  insertUpload(database, {
    fileName,
    sha256,
    format: "csv",
    gz: new Uint8Array([1]),
    ...(sampleId ? { sampleId } : {}),
  });

describe("listRecentRuns", () => {
  it("lists everyone's uploaded audits newest first, without samples or expired uploads", async () => {
    const a = await upload("invoices.csv", "a".repeat(64));
    const b = await upload("timesheet.csv", "b".repeat(64));
    const sample = await upload("orders.csv", "c".repeat(64), "ap-invoices");
    const expired = await upload("old.csv", "d".repeat(64));
    await database.execute(
      sql`UPDATE uploads SET expires_at = now() - interval '1 hour' WHERE id = ${expired.id}`,
    );

    const first = await createRun(database, a.id, 1);
    await updateRun(database, first, { status: "done", costUsd: 0.0481, domain: "receivables" });
    await database.execute(
      sql`UPDATE runs SET created_at = now() - interval '5 minutes' WHERE id = ${first}`,
    );
    const second = await createRun(database, b.id, 1);
    await createRun(database, sample.id, 1);
    await createRun(database, expired.id, 1);

    const rows = await listRecentRuns(database);
    expect(rows.map((r) => r.runId)).toEqual([second, first]);
    expect(rows[1]).toMatchObject({
      fileName: "invoices.csv",
      status: "done",
      domain: "receivables",
      costUsd: 0.0481,
    });
  });

  it("honours the limit", async () => {
    const a = await upload("a.csv", "e".repeat(64));
    for (let i = 0; i < 3; i += 1) await createRun(database, a.id, 1);
    expect(await listRecentRuns(database, 2)).toHaveLength(2);
  });
});
