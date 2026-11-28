import { describe, expect, it } from "vitest";
import type { Table } from "@/engine/dataset/types";
import { applyMasking } from "@/engine/mask/mask";
import { profileColumn } from "@/engine/profile/column";
import { getPack } from "@/packs";
import { PACK_ROLES, type S1Pack } from "./pack-roles";
import {
  applicabilityRequest,
  claimRequest,
  columnBrief,
  columnRequest,
  domainRequest,
  outcomeRequest,
  routeRequest,
  withheldBrief,
  type ColumnBrief,
} from "./questions";

/** T-36 (AC-36): what a System 1 request may carry, and the fixed question and option ids (§5.10). */
const ROWS = 12;
const range = <T>(f: (i: number) => T) => Array.from({ length: ROWS }, (_, i) => f(i));

const raw: Table = {
  id: "staff",
  origin: "staff.csv",
  rows: ROWS,
  locator: { kind: "line", headerLine: 1 },
  columns: [
    { id: "employee_id", header: "employee_id", physical: "string" },
    { id: "email", header: "email", physical: "string" },
    { id: "religion", header: "religion", physical: "string" },
    { id: "department", header: "department", physical: "string" },
    { id: "bonus", header: "bonus", physical: "number" },
  ],
  values: [
    range((i) => `E${String(i).padStart(3, "0")}`),
    range((i) => `person${i}@example.com`),
    range((i) => (i % 2 ? "faith-a" : "faith-b")),
    range((i) => ["Sales", "Ops", "Finance"][i % 3] ?? "Sales"),
    range((i) => (i < 9 ? 1000 + i * 10 : null)),
  ],
};
const [table] = applyMasking({ sha256: "", format: "csv", tables: [raw] }).tables;
if (!table) throw new Error("table expected");
const brief = (index: number) => columnBrief(profileColumn(table, index), table.values[index] ?? []);

describe("column briefs (AC-36)", () => {
  it("gives filled share and distinct count in words, with at most 5 samples", () => {
    expect(brief(0)).toEqual({
      header: "employee_id",
      type: "string",
      filled: "all rows",
      distinct: "all different",
      samples: ["E000", "E001", "E002", "E003", "E004"],
    });
    expect(brief(3)).toMatchObject({ distinct: "a few", filled: "all rows" });
    expect(brief(4)).toMatchObject({ filled: "some rows", type: "number" });
  });

  it("sends no sample values for a masked column", () => {
    expect(table.columns[1]?.masked).toBe(true);
    expect(brief(1)?.samples).toEqual([]);
  });

  it("builds nothing for a special-category column", () => {
    expect(table.columns[2]?.specialCategory).toBe(true);
    expect(brief(2)).toBeNull();
  });

  it("holds one subject and no row in each column request", () => {
    const b = brief(3);
    if (!b) throw new Error("brief expected");
    const request = columnRequest("hr", b);
    const text = JSON.stringify(request.state);
    expect(Object.keys(request.state as object)).toEqual(["domain", "column"]);
    expect(request.state).toMatchObject({ domain: "employee list", column: { header: "department" } });
    // No other column's header or value appears in the request.
    for (const other of ["employee_id", "E000", "email", "religion", "faith-a", "bonus"]) {
      expect(text).not.toContain(other);
    }
  });

  it("withholds the header and samples when re-reading after instruction-like text", () => {
    const b = brief(0);
    if (!b) throw new Error("brief expected");
    expect(withheldBrief(b)).toMatchObject({ header: "[withheld]", samples: [] });
  });
});

describe("question and option ids (§5.10, must not change)", () => {
  const b: ColumnBrief = {
    header: "debit",
    type: "number",
    filled: "all rows",
    distinct: "many",
    samples: [],
  };

  it("domain first pick: headers and types only, both option orders", () => {
    const request = domainRequest([{ header: "debit", physical: "number" }]);
    expect(request.state).toEqual({ columns: [{ header: "debit", type: "number" }] });
    expect(Object.keys(request.questions)).toEqual(["fits_supported", "domain", "domain_reversed"]);
    const options = (id: string) => {
      const q = request.questions[id];
      return q?.type === "choice" ? Object.keys(q.criteria) : [];
    };
    expect(options("domain")).toEqual(["ledger", "sales_orders", "hr"]);
    expect(options("domain_reversed")).toEqual(["hr", "sales_orders", "ledger"]);
  });

  it("column reading for a pack: measures, the pack role and the general roles, then the injection screen", () => {
    const request = columnRequest("ledger", b);
    expect(Object.keys(request.questions)).toEqual([
      "measures",
      "has_role",
      "role",
      "is_outcome",
      "is_protected",
      "is_entity_id",
      "is_ordinal_scale",
      "is_tenure",
      "instruction_like",
    ]);
    const role = request.questions.role;
    expect(role?.type === "choice" && Object.keys(role.criteria)).toEqual([
      "entry",
      "account",
      "date",
      "debit",
      "credit",
      "user",
      "close_date",
    ]);
    expect(request.questions.has_role?.instructions).toBe(
      "Is `column` one of the fields a general ledger journal needs: entry number, account, posting date, debit, credit, posted by, period close date?",
    );
    const measures = request.questions.measures;
    expect(measures?.type === "choice" && Object.keys(measures.criteria)).toEqual([
      "id",
      "currency",
      "percent",
      "quantity",
      "hours",
      "date",
      "category",
      "text",
    ]);
  });

  it("outcome follow-up, applicability, claim and router", () => {
    const outcome = outcomeRequest("left_firm", ["Yes", "No"]);
    expect(outcome.questions.positive_value).toMatchObject({ criteria: { Yes: null, No: null } });
    expect(Object.keys(applicabilityRequest("benford", "Benford's law", b).questions)).toEqual(["applies"]);
    expect(applicabilityRequest("id_gaps", "Gaps", b).questions.applies?.instructions).toBe(
      "Is `column` an identifier that is expected to run in sequence without gaps?",
    );
    const facts = Array.from({ length: 30 }, (_, i) => `fact ${i}`);
    const claim = claimRequest("Debits match credits.", facts);
    expect((claim.state as { facts: string[] }).facts).toHaveLength(20);
    expect(Object.keys(claim.questions)).toEqual(["supported", "claims_cause", "judges_person"]);
    const route = routeRequest(
      "What is the net balance?",
      ["debit", "credit"],
      ["net balance"],
      ["Unusual users (under 1% of lines)"],
    );
    expect(Object.keys(route.questions)).toEqual(["changes_rules", "one_person", "answerable", "clear"]);
    expect(route.state).toEqual({
      question: "What is the net balance?",
      columns: ["debit", "credit"],
      metrics: ["net balance"],
      checks: ["Unusual users (under 1% of lines)"],
    });
  });
});

describe("pack roles asked about (§5.9.4)", () => {
  it.each<S1Pack>(["ledger", "sales-orders", "hr"])("asks about exactly the %s pack's role ids", (pack) => {
    // The option texts are the spec's words, kept in pack-roles.ts; the ids must stay those the pack maps.
    expect(PACK_ROLES[pack].roles.map((r) => r.id)).toEqual(getPack(pack).roles.map((r) => r.id));
  });
});
