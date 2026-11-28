import { describe, expect, it } from "vitest";
import { RefusedError } from "@/lib/errors";
import { parseFile } from "@/engine/parse";
import { checkSql, runSql, schemaOf } from "./sandbox";

/** T-20 (AC-20): only one SELECT, no WITH RECURSIVE or blocked functions, and a 2-second kill. */
const dataset = await parseFile(
  new TextEncoder().encode(
    ["vendor,amount,contact_email", "Acme,100,a@acme.com", "Acme,50,a@acme.com", "Beta,25,b@beta.com"].join(
      "\n",
    ),
  ),
  "spend.csv",
);

describe("checkSql", () => {
  it.each([
    "DELETE FROM spend",
    "SELECT 1; DROP TABLE spend",
    "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r) SELECT n FROM r",
    "SELECT load_extension('x')",
    "PRAGMA table_info(spend)",
    "ATTACH DATABASE 'x' AS y",
    "not sql at all",
  ])("rejects %j", (sql) => {
    expect(() => checkSql(sql)).toThrow(RefusedError);
  });

  it("accepts one SELECT, with or without a trailing semicolon", () => {
    expect(checkSql("SELECT vendor, SUM(amount) FROM spend GROUP BY vendor;")).toBe(
      "SELECT vendor, SUM(amount) FROM spend GROUP BY vendor",
    );
  });
});

describe("runSql", () => {
  it("answers from an in-memory copy in a separate process", async () => {
    const result = await runSql(
      dataset,
      "SELECT vendor, SUM(amount) AS spend FROM spend GROUP BY vendor ORDER BY spend DESC",
    );
    expect(result.rows).toEqual([
      { vendor: "Acme", spend: 150 },
      { vendor: "Beta", spend: 25 },
    ]);
  });

  it("leaves personal columns out of the copy", async () => {
    expect(schemaOf(dataset)).not.toContain("contact_email");
    await expect(runSql(dataset, "SELECT contact_email FROM spend")).rejects.toThrow(/no such column/);
  });

  it("returns a refused query as a rejected promise, never a throw, so Ask can fall back to one path", async () => {
    // Seen in the live suite on 2026-11-28: a query the rules refuse escaped `.catch` and ended the question.
    const pending = runSql(dataset, "WITH RECURSIVE n(x) AS (SELECT 1) SELECT x FROM n");
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toBeInstanceOf(RefusedError);
  });

  it("kills a query that runs too long", async () => {
    const slow =
      "SELECT COUNT(*) FROM spend a, spend b, spend c, spend d, spend e, spend f, spend g, spend h, spend i, spend j, spend k, spend l, spend m, spend n, spend o, spend p, spend q, spend r, spend s, spend t";
    const started = Date.now();
    await expect(runSql(dataset, slow, 300)).rejects.toThrow(/longer than 0.3 s/);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
