import { describe, expect, it } from "vitest";
import { RefusedError } from "@/lib/errors";
import { parseFile } from "@/engine/parse";
import { checkSql, MAX_RESULT_ROWS, runSql, schemaOf, SQL_TIMEOUT_MS } from "./sandbox";

/** T-20 (AC-20): only one SELECT, no WITH RECURSIVE or blocked functions, and a 10-second kill. */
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

  it("copies every column of the user's own file, so a question naming a person can be answered", async () => {
    expect(schemaOf(dataset)).toContain("contact_email");
    const result = await runSql(
      dataset,
      "SELECT SUM(amount) AS spend FROM spend WHERE contact_email = 'a@acme.com'",
    );
    expect(result.rows).toEqual([{ spend: 150 }]);
  });

  it("reads every row and returns at most the display cap, with the full count", async () => {
    const result = await runSql(dataset, "SELECT vendor FROM spend");
    expect(result).toMatchObject({ total: 3, truncated: false });
    expect(MAX_RESULT_ROWS).toBe(500);
    expect(SQL_TIMEOUT_MS).toBe(10_000);
  });

  it("returns a refused query as a rejected promise, never a throw, so Ask can send the error back once", async () => {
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
