import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { resetTables, testDb } from "@/server/db/test-db";
import { json, TEST_SECRETS, setupRouteTestEnv } from "@/server/session/route-test-env";

/** T-25 (passcode part): wrong passcodes are refused, and the sixth in an hour is rate-limited. */
setupRouteTestEnv();
const { POST } = await import("./route");

let database: Db;
beforeAll(async () => {
  database = await testDb();
});
afterEach(async () => resetTables(database));

const attempt = (passcode: string) =>
  POST(
    new Request("https://x.test/api/session", {
      ...json({ passcode }),
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.9" },
    }),
  );

describe("POST /api/session", () => {
  it("sets an httpOnly session cookie for the right passcode", async () => {
    const res = await attempt(TEST_SECRETS.APP_PASSCODE);
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(
      /^tk_session=\d+\.[0-9a-f]{64}; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/,
    );
  });

  it("refuses wrong passcodes and rate-limits the sixth in an hour", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await attempt("wrong-passcode")).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });
});
