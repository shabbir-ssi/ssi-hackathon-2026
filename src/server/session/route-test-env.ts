import "server-only";
import { signSession } from "./session";

/**
 * Test-only environment for Route Handler tests: points the app's database at the local test database and
 * sets throwaway secrets (never real ones). Call before importing a route module.
 */
export const TEST_SECRETS = {
  APP_PASSCODE: "test-passcode-123",
  SESSION_SECRET: "test-session-secret-0123456789abcdef",
  CRON_SECRET: "test-cron-secret-123",
} as const;

export function setupRouteTestEnv(): void {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "postgres://localhost:5432/two_key_test";
  Object.assign(process.env, TEST_SECRETS);
}

/** A request carrying a valid session cookie. */
export function authed(url: string, init: RequestInit = {}): Request {
  const { value } = signSession(TEST_SECRETS.SESSION_SECRET, new Date());
  const headers = new Headers(init.headers);
  headers.set("cookie", `tk_session=${value}`);
  headers.set("x-forwarded-for", "198.51.100.4");
  return new Request(url, { ...init, headers });
}

export const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
