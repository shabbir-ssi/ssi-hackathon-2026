import { describe, expect, it } from "vitest";
import { visitorHash } from "./session";

const SECRET = "s".repeat(32);
const now = new Date("2026-11-27T10:00:00Z");
const request = (headers: Record<string, string>) => new Request("https://x.test/api", { headers });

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

  it("gives different visitors different keys, and a request with no forwarded IP a stable one", () => {
    const one = visitorHash(SECRET, request({ "x-forwarded-for": "203.0.113.7" }), now);
    const two = visitorHash(SECRET, request({ "x-forwarded-for": "198.51.100.9" }), now);
    expect(one).not.toBe(two);
    expect(visitorHash(SECRET, request({}), now)).toBe(visitorHash(SECRET, request({}), now));
  });
});
