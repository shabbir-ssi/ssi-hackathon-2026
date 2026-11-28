import { describe, expect, it } from "vitest";
import { env } from "@/lib/env";
import { answerCacheKey } from "./answer-key";

describe("answerCacheKey", () => {
  it("scopes the normalised question to the deployed commit", () => {
    expect(answerCacheKey("what is revenue by month", "0123456789abcdef")).toBe(
      "0123456789ab|what is revenue by month",
    );
  });

  it("gives a different key for the same question after a new deploy", () => {
    expect(answerCacheKey("top customers", "aaaaaaaaaaaa")).not.toBe(
      answerCacheKey("top customers", "bbbbbbbbbbbb"),
    );
  });

  it("uses 'local' when no deploy commit is set", () => {
    expect(env("build", {}).VERCEL_GIT_COMMIT_SHA).toBe("local");
    expect(answerCacheKey("q", env("build", {}).VERCEL_GIT_COMMIT_SHA)).toBe("local|q");
  });
});
