import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { encodeDataset } from "@/engine/dataset/codec";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import type { Db } from "@/server/db/client";
import { createRun, updateRun } from "@/server/db/queries/runs";
import { resetTables, testDb } from "@/server/db/test-db";
import { authed, json, setupRouteTestEnv } from "@/server/session/route-test-env";

/** T-4 (route part) and T-16 (AC-16): limits on the server, and the same dataset reused at zero cost. */
setupRouteTestEnv();
const { POST } = await import("./route");

let database: Db;
beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => resetTables(database));

const URL = "https://x.test/api/uploads";

async function payload(csv: string) {
  const dataset = await parseFile(new TextEncoder().encode(csv), "sales.csv");
  const { base64 } = await encodeDataset(dataset);
  return { fileName: "sales.csv", format: "csv", datasetGz: base64 };
}

describe("POST /api/uploads", () => {
  it("accepts an upload with no passcode or sign-in (§9 #32)", async () => {
    const res = await POST(new Request(URL, json(await payload("a,b\n1,2"))));
    expect(res.status).not.toBe(401);
    expect(res.ok).toBe(true);
  });

  it("refuses a body over 4.5 MB before reading it", async () => {
    const res = await POST(
      authed(URL, { method: "POST", headers: { "content-length": String(5_000_000) }, body: "{}" }),
    );
    expect(res.status).toBe(413);
  });

  it("refuses data that is not a valid dataset", async () => {
    const res = await POST(
      authed(URL, json({ fileName: "x.csv", format: "csv", datasetGz: "bm90IGd6aXA=" })),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_dataset");
  });

  it("refuses any format other than CSV with a friendly message (§9 #36)", async () => {
    const csv = await payload("a,b\n1,2");
    for (const format of ["xlsx", "json", "xml"]) {
      const res = await POST(authed(URL, json({ ...csv, fileName: `book.${format}`, format })));
      expect(res.status).toBe(400);
      const { error } = await res.json();
      expect(error.code).toBe("invalid_dataset");
      expect(error.message).toBe("Only CSV files are supported. Save your sheet as CSV and try again.");
    }
  });

  it("refuses a dataset whose own format is not CSV, even when the body says csv", async () => {
    const dataset = { ...(await parseFile(new TextEncoder().encode("a,b\n1,2"), "x.csv")), format: "xlsx" };
    const { base64 } = await encodeDataset(dataset as unknown as Dataset);
    const res = await POST(authed(URL, json({ fileName: "x.csv", format: "csv", datasetGz: base64 })));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_dataset");
  });

  it("stores a new dataset, then returns its finished audit when the same data comes again", async () => {
    const body = await payload("region,amount\nNorth,10\nSouth,20");
    const first = await (await POST(authed(URL, json(body)))).json();
    expect(first).toEqual({ uploadId: expect.any(String), reused: false });

    const runId = await createRun(database, first.uploadId, 0);
    await updateRun(database, runId, { status: "done" });
    const second = await (await POST(authed(URL, json({ ...body, fileName: "renamed.csv" })))).json();
    expect(second).toEqual({ uploadId: first.uploadId, reused: true, runId });
  });
});
