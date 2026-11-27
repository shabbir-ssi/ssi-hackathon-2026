import { describe, expect, it } from "vitest";
import { PasscodeError } from "@/lib/errors";
import { cookieHeader, readCookie, requireSession, signSession, validSession, visitorHash } from "./session";

const SECRET = "s".repeat(32);
const now = new Date("2026-11-27T10:00:00Z");
const request = (headers: Record<string, string>) => new Request("https://x.test/api", { headers });

describe("session cookie", () => {
  it("is valid for 7 days and then expires", () => {
    const { value, maxAge } = signSession(SECRET, now);
    expect(maxAge).toBe(7 * 86_400);
    expect(validSession(SECRET, value, now)).toBe(true);
    expect(validSession(SECRET, value, new Date(now.getTime() + 8 * 86_400_000))).toBe(false);
  });

  it("rejects a forged or tampered cookie", () => {
    const { value } = signSession(SECRET, now);
    const [expires] = value.split(".");
    expect(validSession(SECRET, `${Number(expires) + 999}.${value.split(".")[1]}`, now)).toBe(false);
    expect(validSession("t".repeat(32), value, now)).toBe(false);
    expect(validSession(SECRET, undefined, now)).toBe(false);
  });

  it("is httpOnly, Secure and SameSite=Lax, and is read back from the request", () => {
    const { value, maxAge } = signSession(SECRET, now);
    expect(cookieHeader(value, maxAge)).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    const req = request({ cookie: `other=1; tk_session=${value}` });
    expect(readCookie(req)).toBe(value);
    expect(() => requireSession(SECRET, req, now)).not.toThrow();
    expect(() => requireSession(SECRET, request({}), now)).toThrow(PasscodeError);
  });
});

describe("visitor hash", () => {
  it("depends on the first forwarded IP and the day, and never contains the IP", () => {
    const a = visitorHash(SECRET, request({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }), now);
    const b = visitorHash(SECRET, request({ "x-forwarded-for": "203.0.113.7" }), now);
    const tomorrow = visitorHash(
      SECRET,
      request({ "x-forwarded-for": "203.0.113.7" }),
      new Date("2026-11-28T10:00:00Z"),
    );
    expect(a).toBe(b);
    expect(a).not.toBe(tomorrow);
    expect(a).not.toContain("203.0.113.7");
  });
});
