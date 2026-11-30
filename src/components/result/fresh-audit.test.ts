import { describe, expect, it } from "vitest";
import { freshAuditBody, freshAuditError, freshRunId } from "./fresh-audit";

describe("fresh audit", () => {
  it("asks for a new audit of the same upload, never the stored one", () => {
    expect(freshAuditBody("u-1")).toEqual({ uploadId: "u-1", fresh: true });
  });

  it("reads the new run id from the reply", () => {
    expect(freshRunId({ runId: "r-9", reused: false })).toBe("r-9");
    expect(freshRunId({})).toBeNull();
    expect(freshRunId(null)).toBeNull();
  });

  it("says a file no longer stored must be uploaded again", () => {
    expect(freshAuditError(404, { error: { code: "not_found", message: "Upload not found." } })).toMatch(
      /no longer stored.*Upload it again/,
    );
  });

  it("passes the server's own message through, e.g. the daily limit", () => {
    expect(
      freshAuditError(429, { error: { message: "You have used today's 5 audits. Samples still work." } }),
    ).toBe("You have used today's 5 audits. Samples still work.");
    expect(freshAuditError(500, null)).toMatch(/could not be started/);
  });
});
