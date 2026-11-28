import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { budgetState } from "@/server/budget/budget";
import { CAPS } from "@/server/budget/run-budget";
import type { Db } from "@/server/db/client";
import { createRun, getRun, updateRun } from "@/server/db/queries/runs";
import { insertUpload } from "@/server/db/queries/uploads";
import { runs } from "@/server/db/schema";
import { resetTables, testDb } from "@/server/db/test-db";
import { authed, json, setupRouteTestEnv } from "@/server/session/route-test-env";

/** POST /api/runs (T-27): reuse, no domain field, admission and workflow start. */
const started = vi.hoisted(() => [] as unknown[][]);
vi.mock("workflow/api", () => ({
  start: async (_fn: unknown, args: unknown[]) => {
    started.push(args);
    return { runId: "wrun_test" };
  },
}));

setupRouteTestEnv();
const { POST } = await import("./route");

let database: Db;
beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => {
  started.length = 0;
  await resetTables(database);
});

async function upload(): Promise<string> {
  const dataset = await parseFile(
    new TextEncoder().encode(
      "order_no,customer,order_date,revenue\nS1,Acme,2026-01-02,10\nS2,Beta,2026-01-03,20",
    ),
    "orders.csv",
  );
  const { base64 } = await encodeDataset(dataset);
  return (
    await insertUpload(database, {
      fileName: "orders.csv",
      sha256: dataset.sha256,
      format: "csv",
      gz: Buffer.from(base64, "base64"),
    })
  ).id;
}

const URL = "https://x.test/api/runs";

describe("POST /api/runs", () => {
  it("returns the finished audit of the same upload without starting anything", async () => {
    const uploadId = await upload();
    const runId = await createRun(database, uploadId, 0);
    await updateRun(database, runId, { status: "done" });
    const res = await POST(authed(URL, json({ uploadId })));
    expect(await res.json()).toEqual({ runId, reused: true });
    expect(started).toHaveLength(0);
  });

  it("accepts no domain: a body naming one is refused with 400 before anything is reserved (AC-27)", async () => {
    const uploadId = await upload();
    for (const domain of ["hr", "sales-orders"]) {
      const res = await POST(authed(URL, json({ uploadId, domain })));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatchObject({ code: "invalid_request" });
    }
    expect(started).toHaveLength(0);
    expect((await budgetState(database)).reserved).toBe(0);
  });

  it("admits a fresh audit: reserves its cap, creates the run with no domain and starts the workflow", async () => {
    const uploadId = await upload();
    const res = await POST(authed(URL, json({ uploadId })));
    const body = await res.json();
    expect(body).toEqual({ runId: expect.any(String), reused: false });
    expect(started).toEqual([[body.runId]]);
    const run = await getRun(database, body.runId);
    expect(run.workflowRunId).toBe("wrun_test");
    expect(run.domain).toBeNull();
    expect((await budgetState(database)).reserved).toBe(CAPS.audit);
  });

  it("starts a fresh audit when asked, even with a finished one on file", async () => {
    const uploadId = await upload();
    const done = await createRun(database, uploadId, 0);
    await updateRun(database, done, { status: "done" });
    const body = await (await POST(authed(URL, json({ uploadId, fresh: true })))).json();
    expect(body).toEqual({ runId: expect.any(String), reused: false });
    expect(body.runId).not.toBe(done);
    expect(started).toEqual([[body.runId]]);
  });

  it("never reuses a run stored before the domain prompt was removed: a new audit starts", async () => {
    const uploadId = await upload();
    const legacy = await createRun(database, uploadId, 0);
    await database.update(runs).set({ status: "needs_domain" }).where(eq(runs.id, legacy));
    const body = await (await POST(authed(URL, json({ uploadId })))).json();
    expect(body).toEqual({ runId: expect.any(String), reused: false });
    expect(body.runId).not.toBe(legacy);
  });

  it("answers 404 for an unknown upload and reserves nothing", async () => {
    const res = await POST(authed(URL, json({ uploadId: "00000000-0000-4000-8000-000000000000" })));
    expect(res.status).toBe(404);
    expect(started).toHaveLength(0);
    expect((await budgetState(database)).reserved).toBe(0);
  });
});
