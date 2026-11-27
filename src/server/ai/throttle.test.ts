import { describe, expect, it } from "vitest";
import { QuotaError } from "@/lib/errors";
import { Limiter, MAX_CONCURRENT, retryDelayMs, withRateLimitRetry } from "./throttle";

/** T-32 (AC-32): at most 4 calls at once per run; 429 waits for Retry-After, up to 3 retries, then fails cleanly. */
const rateLimited = (retryAfter?: string) =>
  Object.assign(new Error("Too Many Requests"), {
    statusCode: 429,
    responseHeaders: { "retry-after": retryAfter },
  });

describe("Limiter", () => {
  it("never runs more than 4 tasks at once", async () => {
    const limiter = new Limiter();
    let peak = 0;
    const task = async () => {
      peak = Math.max(peak, limiter.running);
      await new Promise((r) => setTimeout(r, 5));
    };
    await Promise.all(Array.from({ length: 20 }, () => limiter.run(task)));
    expect(peak).toBe(MAX_CONCURRENT);
    expect(limiter.running).toBe(0);
  });

  it("frees its slot when a task fails", async () => {
    const limiter = new Limiter(1);
    await expect(limiter.run(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(limiter.run(async () => "next")).resolves.toBe("next");
  });
});

describe("rate-limit retries", () => {
  it("waits for Retry-After, then succeeds", async () => {
    const waits: number[] = [];
    let calls = 0;
    const result = await withRateLimitRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw rateLimited("2");
        return "ok";
      },
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(result).toBe("ok");
    expect(waits).toEqual([2000, 2000]);
  });

  it("backs off 1, 2, 4 s without Retry-After and fails cleanly after 3 retries", async () => {
    const waits: number[] = [];
    const run = withRateLimitRetry(
      () => Promise.reject(rateLimited()),
      async (ms) => {
        waits.push(ms);
      },
    );
    await expect(run).rejects.toBeInstanceOf(QuotaError);
    await expect(run).rejects.toThrow(/try again in a minute/);
    expect(waits).toEqual([1000, 2000, 4000]);
  });

  it("does not retry other errors", async () => {
    let calls = 0;
    await expect(
      withRateLimitRetry(async () => {
        calls += 1;
        throw Object.assign(new Error("bad request"), { statusCode: 400 });
      }),
    ).rejects.toThrow("bad request");
    expect(calls).toBe(1);
    expect(retryDelayMs(new Error("x"), 0)).toBeNull();
  });
});
