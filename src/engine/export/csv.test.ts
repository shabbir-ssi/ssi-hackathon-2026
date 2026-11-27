import { describe, expect, it } from "vitest";
import { escapeCell, findingsCsv } from "./csv";

/** T-30 (AC-30, CSV part): formula-looking cells are neutralised. */
describe("CSV export", () => {
  it.each(["=SUM(A1)", "+1", "-2+3", "@cmd", "\tx", "\rx"])("prefixes %j with an apostrophe", (value) => {
    expect(escapeCell(value).replace(/^"|"$/g, "").startsWith("'")).toBe(true);
  });

  it("quotes commas, quotes and newlines", () => {
    expect(escapeCell('a,"b"')).toBe('"a,""b"""');
    expect(escapeCell("plain")).toBe("plain");
    expect(escapeCell(null)).toBe("");
  });

  it("writes one row per finding with its evidence hash", () => {
    const csv = findingsCsv([
      {
        id: "f1",
        severity: "high",
        status: "proven",
        title: "Duplicate payments",
        claim: "=HYPERLINK(1)",
        tool: "key_uniqueness",
        hits: 2,
        where: ["line 4", "line 9"],
        proposedBy: "code",
        resultHash: "abc",
      },
    ]);
    const [header, row] = csv.split("\r\n");
    expect(header).toBe(
      "id,severity,status,check,finding,method,affected,where,reason,proposed_by,evidence_hash",
    );
    expect(row).toBe(
      "f1,high,proven,Duplicate payments,'=HYPERLINK(1),key_uniqueness,2,line 4; line 9,,code,abc",
    );
  });
});
