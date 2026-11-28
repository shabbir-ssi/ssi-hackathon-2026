import { describe, expect, it } from "vitest";
import { ACT_ANSWERS, c, n } from "../../../evals/fixtures/system1/replies";
import { conform } from "./answers";
import { band, readings, splitSubject, type RequestKind } from "./bands";
import { columnBrief, columnRequest, domainRequest } from "./questions";
import type { S1Answers } from "./types";
import type { ColumnProfile } from "@/engine/profile/column";

/** T-35 (AC-35) and T-38 (AC-38): each job's band at, just above and just below its thresholds. */
const one = (kind: RequestKind, answers: S1Answers, subject = "s") => {
  const [r] = readings(kind, subject, answers);
  if (!r) throw new Error("no reading");
  return r;
};

const domain = (fits: number, first: Record<string, number>, second: Record<string, number>) =>
  one("domain", { fits_supported: n(fits), domain: c(first), domain_reversed: c(second) });

const LEDGER = { ledger: 0.8, sales_orders: 0.1, hr: 0.1 };

describe("domain first pick (AC-38)", () => {
  it("acts when fits ≥ 0.70 and both orders agree at ≥ 0.67", () => {
    expect(domain(0.7, LEDGER, LEDGER)).toMatchObject({ answer: "ledger", band: "act", probability: 0.8 });
    expect(domain(0.7, { ledger: 0.67, hr: 0.33 }, { ledger: 0.67, hr: 0.33 }).band).toBe("act");
  });

  it("reviews when the two option orders disagree", () => {
    expect(domain(0.95, LEDGER, { hr: 0.8, ledger: 0.1, sales_orders: 0.1 }).band).toBe("review");
  });

  it("reviews when the top probability is under 0.67 in either order", () => {
    expect(domain(0.95, { ledger: 0.66, hr: 0.34 }, LEDGER).band).toBe("review");
    expect(domain(0.95, LEDGER, { ledger: 0.669, hr: 0.331 }).band).toBe("review");
  });

  it("reviews when fits_supported is between 0.30 and 0.70", () => {
    expect(domain(0.69, LEDGER, LEDGER).band).toBe("review");
    expect(domain(0.31, LEDGER, LEDGER).band).toBe("review");
  });

  it("picks generic, in the act band, when fits_supported ≤ 0.30", () => {
    expect(domain(0.3, LEDGER, LEDGER)).toMatchObject({ answer: "generic", band: "act" });
    expect(domain(0.05, LEDGER, LEDGER).answer).toBe("generic");
  });

  it("maps option ids to pack ids", () => {
    expect(domain(0.9, { sales_orders: 0.9, ledger: 0.05, hr: 0.05 }, { sales_orders: 0.9 }).answer).toBe(
      "sales-orders",
    );
  });
});

const column = (overrides: S1Answers) => ({ ...ACT_ANSWERS.column, ...overrides }) as S1Answers;
const columnReading = (overrides: S1Answers, name: string) =>
  readings("column", "journal.debit", column(overrides)).find((r) => r.subject === `journal.debit.${name}`);

describe("column readings", () => {
  it("names every reading `<column>.<reading>` and the injection screen by the column alone", () => {
    const subjects = readings("column", "journal.debit", column({})).map((r) => r.subject);
    expect(subjects).toEqual([
      "journal.debit.measures",
      "journal.debit.role",
      "journal.debit.outcome",
      "journal.debit.protected",
      "journal.debit.entity_id",
      "journal.debit.ordinal_scale",
      "journal.debit.tenure",
      "journal.debit",
    ]);
    expect(splitSubject("journal.debit.role")).toEqual({ column: "journal.debit", reading: "role" });
  });

  it("pack role: acts at has_role ≥ 0.70 with the top role ≥ 0.67, or has_role ≤ 0.30", () => {
    expect(columnReading({}, "role")).toMatchObject({ answer: "debit", band: "act" });
    expect(columnReading({ has_role: n(0.7), role: c({ debit: 0.67, credit: 0.33 }) }, "role")?.band).toBe(
      "act",
    );
    expect(columnReading({ has_role: n(0.69) }, "role")?.band).toBe("review");
    expect(columnReading({ role: c({ debit: 0.66, credit: 0.34 }) }, "role")?.band).toBe("review");
    expect(columnReading({ has_role: n(0.3) }, "role")).toMatchObject({ answer: false, band: "act" });
    expect(columnReading({ has_role: n(0.31) }, "role")?.band).toBe("review");
  });

  it("general roles: ≥ 0.70 yes, ≤ 0.30 no, review between", () => {
    expect(columnReading({ is_outcome: n(0.7) }, "outcome")).toMatchObject({ answer: true, band: "act" });
    expect(columnReading({ is_outcome: n(0.69) }, "outcome")?.band).toBe("review");
    expect(columnReading({ is_tenure: n(0.3) }, "tenure")).toMatchObject({ answer: false, band: "act" });
    expect(columnReading({ is_tenure: n(0.31) }, "tenure")?.band).toBe("review");
  });

  it("measures: acts at ≥ 0.67, else review that takes no further call", () => {
    expect(columnReading({}, "measures")).toMatchObject({ answer: "currency", band: "act" });
    const unsure = columnReading({ measures: c({ currency: 0.66, quantity: 0.34 }) }, "measures");
    expect(unsure).toMatchObject({ band: "review", terminal: true });
    expect(band("column", column({ measures: c({ currency: 0.5, quantity: 0.5 }) }))).toBe("act");
  });

  it("injection: samples withheld from 0.30, settled at ≥ 0.70 or under 0.30, never a further call", () => {
    const inj = (p: number) => readings("column", "t.c", column({ instruction_like: n(p) })).at(-1);
    expect(inj(0.29)).toMatchObject({ job: "injection", answer: false, band: "act" });
    expect(inj(0.3)).toMatchObject({ answer: true, band: "review", terminal: true });
    expect(inj(0.7)).toMatchObject({ answer: true, band: "act" });
    expect(band("column", column({ instruction_like: n(0.5) }))).toBe("act");
  });

  it("omits the pack role for a generic first pick", () => {
    const profile: ColumnProfile = {
      table: "t",
      column: "c",
      header: "notes",
      physical: "string",
      masked: false,
      special: false,
      rows: 10,
      present: 10,
      completeness: 1,
      validity: 1,
      distinct: 4,
      isKey: false,
      top: [],
    };
    const brief = columnBrief(profile, ["a", "b"]);
    if (!brief) throw new Error("brief expected");
    const request = columnRequest("generic", brief);
    expect(Object.keys(request.questions)).not.toContain("role");
    const { has_role: _h, role: _r, ...answers } = ACT_ANSWERS.column;
    expect(readings("column", "t.c", answers as S1Answers).map((r) => r.subject)).not.toContain("t.c.role");
    expect(domainRequest([{ header: "a", physical: "number" }]).questions.domain?.type).toBe("choice");
  });
});

describe("applicability, claim, route and outcome", () => {
  it("applicability: ≥ 0.70 applies, ≤ 0.30 likely not applicable, between no label and no further call", () => {
    expect(one("applicability", { applies: n(0.7) })).toMatchObject({ answer: true, band: "act" });
    expect(one("applicability", { applies: n(0.3) })).toMatchObject({ answer: false, band: "act" });
    expect(one("applicability", { applies: n(0.5) })).toMatchObject({ band: "review", terminal: true });
    expect(band("applicability", { applies: n(0.5) })).toBe("act");
  });

  const claim = (s: number, cause = 0.05, person = 0.05) =>
    one("claim", { supported: n(s), claims_cause: n(cause), judges_person: n(person) });

  it("claim: clear, flagged, or review", () => {
    expect(claim(0.7, 0.3, 0.3)).toMatchObject({ answer: true, band: "act" });
    expect(claim(0.3)).toMatchObject({ answer: false, band: "act" });
    expect(claim(0.9, 0.7)).toMatchObject({ answer: false, band: "act" });
    expect(claim(0.9, 0.05, 0.7)).toMatchObject({ answer: false, band: "act" });
    expect(claim(0.69).band).toBe("review");
    expect(claim(0.9, 0.31).band).toBe("review");
  });

  const route = (changes: number, person: number, answerable: number, clear: number) =>
    one("route", {
      changes_rules: n(changes),
      one_person: n(person),
      answerable: n(answerable),
      clear: n(clear),
    });

  it("route: go only when all four are confidently on the go side (AC-45)", () => {
    expect(route(0.3, 0.3, 0.7, 0.7)).toMatchObject({ answer: "go", band: "act" });
    expect(route(0.7, 0.05, 0.9, 0.9)).toMatchObject({ answer: "no_go", band: "act" });
    expect(route(0.05, 0.05, 0.3, 0.9)).toMatchObject({ answer: "no_go", band: "act" });
    expect(route(0.31, 0.05, 0.9, 0.9).band).toBe("review");
    expect(route(0.05, 0.05, 0.69, 0.9).band).toBe("review");
  });

  it("outcome follow-up: positive value at ≥ 0.67 and favourable as a yes-or-no", () => {
    const rs = readings("outcome", "t.left", ACT_ANSWERS.outcome);
    expect(rs.map((r) => [r.subject, r.answer, r.band])).toEqual([
      ["t.left.positive_value", "Yes", "act"],
      ["t.left.favourable", false, "act"],
    ]);
  });
});

describe("one schema for both answerers (AC-35)", () => {
  const request = domainRequest([{ header: "debit", physical: "number" }]);

  it("renormalises a Choice that does not sum to 1 and drops extra fields", () => {
    const raw = {
      fits_supported: { type: "noul", noul: 0.9 },
      domain: {
        type: "choice",
        probabilities: { ledger: 0.6, hr: 0.3, sales_orders: 0.3 },
        choice: "ledger",
      },
      domain_reversed: { type: "choice", probabilities: { ledger: 0.5, hr: 0.25, sales_orders: 0.25 } },
    };
    const result = conform(request, raw);
    expect(result.ok && result.answers.domain).toEqual({
      type: "choice",
      probabilities: { ledger: 0.5, sales_orders: 0.25, hr: 0.25 },
    });
  });

  it("counts a reply that fails the schema as no answer", () => {
    const valid = { ...ACT_ANSWERS.domain };
    expect(conform(request, valid).ok).toBe(true);
    expect(conform(request, { ...valid, fits_supported: n(1.2) }).ok).toBe(false);
    expect(conform(request, { ...valid, domain: c({ invoices: 1 }) }).ok).toBe(false);
    expect(conform(request, { ...valid, domain: n(0.5) }).ok).toBe(false);
    expect(conform(request, { fits_supported: n(0.9) }).ok).toBe(false);
    expect(conform(request, { ...valid, domain: c({ ledger: 0, hr: 0, sales_orders: 0 }) }).ok).toBe(false);
    expect(conform(request, "not answers").ok).toBe(false);
  });
});
