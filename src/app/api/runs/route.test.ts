import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { encodeDataset } from "@/engine/dataset/codec";
import { parseFile } from "@/engine/parse";
import { budgetState } from "@/server/budget/budget";
import { CAPS } from "@/server/budget/run-budget";
import type { Db } from "@/server/db/client";
import { createRun, getRun, updateRun } from "@/server/db/queries/runs";
import { insertUpload } from "@/server/db/queries/uploads";
import { resetTables, testDb } from "@/server/db/test-db";
import { authed, json, setupRouteTestEnv } from "@/server/session/route-test-env";

/** POST /api/runs: reuse, domain override refusal (AC-21), admission and workflow start. */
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

  it("refuses a chosen domain whose columns are missing, before reserving anything", async () => {
    const uploadId = await upload();
    const res = await POST(authed(URL, json({ uploadId, domain: "hr" })));
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatchObject({
      code: "missing_columns",
      message: expect.stringMatching(/Employee ID/),
    });
    expect((await budgetState(database)).reserved).toBe(0);
  });

  it("admits a fresh audit: reserves its cap, creates the run and starts the workflow", async () => {
    const uploadId = await upload();
    const res = await POST(authed(URL, json({ uploadId, domain: "sales-orders" })));
    const body = await res.json();
    expect(body).toEqual({ runId: expect.any(String), reused: false });
    expect(started).toEqual([[body.runId, "sales-orders"]]);
    expect((await getRun(database, body.runId)).workflowRunId).toBe("wrun_test");
    expect((await budgetState(database)).reserved).toBe(CAPS.audit);
  });

  it("shows a run that stopped to ask the domain again at no cost, and starts a new run once a domain is chosen (§9 #38)", async () => {
    const uploadId = await upload();
    const paused = await createRun(database, uploadId, 0);
    await updateRun(database, paused, { status: "needs_domain", report: { needsDomain: true } });
    expect(await (await POST(authed(URL, json({ uploadId })))).json()).toEqual({
      runId: paused,
      reused: true,
    });
    expect(started).toHaveLength(0);

    const res = await POST(authed(URL, json({ uploadId, domain: "sales-orders" })));
    const body = await res.json();
    expect(body).toEqual({ runId: expect.any(String), reused: false });
    expect(body.runId).not.toBe(paused);
    expect(started).toEqual([[body.runId, "sales-orders"]]);
    expect((await getRun(database, body.runId)).domain).toBe("sales-orders");
    expect((await getRun(database, paused)).status).toBe("needs_domain");
  });
});
