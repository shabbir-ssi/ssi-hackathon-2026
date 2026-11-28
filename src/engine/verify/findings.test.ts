import { describe, expect, it } from "vitest";
import { table } from "../cube/fixtures";
import type { Dataset } from "../dataset/types";
import { runTool } from "../tools/registry";
import { TOOL_NAMES } from "../tools/types";
import { checkAiFinding, type AiStatement } from "./ai-findings";
import { codeFindings, FIX_TYPES, type Finding } from "./findings";
import { attachInterpretations, type Interpretation } from "./interpret";
import { claimFor } from "./messages";
import { WITHHELD } from "./notes";
import type { ToolCall } from "./verifier";

const people = table(
  "people",
  ["person_id", "full_name", "level", "age", "site"],
  [
    [1, "Ana", 3, 30, "North"],
    [2, "Ben", 3, 19, "North"],
    [3, "Cy", 1, 18, "North"],
    [3, "Di", 4, 40, "North"],
  ],
);
const dataset: Dataset = {
  sha256: "x",
  format: "csv",
  tables: [
    { ...people, columns: people.columns.map((c) => (c.id === "full_name" ? { ...c, masked: true } : c)) },
  ],
};
const check = { dataset, rows: 4, by: "AI analyst" };
const implies = {
  kind: "implies",
  if: { column: "level", op: ">=", value: 3 },
  then: { column: "age", op: ">=", value: 21 },
};
const say = (call: AiStatement["call"]): AiStatement => ({ statement: "{{hits}} rows look wrong.", call });

/** T-40 (AC-40): every AI finding is kept, with the mark code gave it. */
describe("AI findings are marked, never hidden", () => {
  it("ticks a valid call with hits, from AI, with a severity from the rubric", async () => {
    const call = { tool: "cross_field_rule", args: { table: "people", rule: implies } };
    const f = await checkAiFinding("a1", say(call), check);
    expect(f).toMatchObject({
      id: "a1",
      origin: "ai",
      mark: "verified",
      status: "proven",
      hits: 1,
      severity: "high",
      proposedBy: "AI analyst",
      checkedBy: call,
    });
    expect(f.resultHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("shows a valid call with no hits as checked and unsupported, with the call code ran", async () => {
    const call = { tool: "constant_column", args: { table: "people", column: "age" } };
    const f = await checkAiFinding("a2", say(call), check);
    expect(f).toMatchObject({
      mark: "no_support",
      status: "rejected",
      hits: 0,
      checkedBy: call,
      reason: "code ran constant_column and found no support",
    });
    expect(f.severity).toBeUndefined();
  });

  it.each([
    ["no call", null, "no catalogue check can test this"],
    ["an unknown tool", { tool: "vibes_check", args: {} }, "unknown tool vibes_check"],
    [
      "an unknown column",
      { tool: "constant_column", args: { table: "people", column: "nope" } },
      /could not re-run constant_column: column nope/,
    ],
    [
      "invalid arguments",
      { tool: "constant_column", args: { table: "people" } },
      /could not re-run constant_column: invalid arguments/,
    ],
    [
      "a masked column",
      { tool: "constant_column", args: { table: "people", column: "full_name" } },
      "the call names a masked or special-category column (full_name)",
    ],
  ])("shows %s as not checkable, with the reason", async (_name, call, reason) => {
    const f = await checkAiFinding("a3", say(call), check);
    expect(f).toMatchObject({ mark: "not_checkable", status: "rejected", origin: "ai", hits: 0 });
    expect(f.reason).toMatch(reason);
    expect(f.severity).toBeUndefined();
    expect(f.claim).toBe("{{hits}} rows look wrong.");
  });

  it("shows a call the tool cannot apply as not checkable, with the tool's reason", async () => {
    const call = { tool: "outliers", args: { table: "people", column: "age" } };
    const f = await checkAiFinding("a4", say(call), check);
    expect(f).toMatchObject({ mark: "not_checkable", checkedBy: call });
    expect(f.reason).toMatch(/outliers does not apply/);
  });

  it("holds an AI call to the row cap code keeps for its own trend tests", async () => {
    const call = { tool: "mann_kendall", args: { table: "people", column: "age" } };
    const f = await checkAiFinding("a5", say(call), { ...check, rows: 2001 });
    expect(f).toMatchObject({ mark: "not_checkable", reason: "trend tests are limited to 2000 rows" });
  });
});

const calls: ToolCall[] = [
  {
    id: "c1",
    tool: "key_uniqueness",
    title: "Repeated person_id",
    args: { table: "people", columns: ["person_id"] },
  },
  {
    id: "c2",
    tool: "constant_column",
    title: "Single value in site",
    args: { table: "people", column: "site" },
  },
  {
    id: "c3",
    tool: "constant_column",
    title: "Single value in age",
    args: { table: "people", column: "age" },
  },
  {
    id: "c4",
    tool: "spearman_bh",
    title: "Related columns",
    args: { table: "people", columns: ["level", "age"] },
  },
];
const outputs = new Map(calls.map((c) => [c.id, runTool(dataset, c.tool, c.args)]));
const found = () => codeFindings({ dataset, calls, outputs, rows: 4 });

/** T-42 (AC-42): code writes the claim; the AI only interprets. */
describe("findings code found on its own", () => {
  it("has a fixed message for every catalogue tool", () => {
    const probe = { applicable: true, hits: [], measures: { hits: 2 } };
    for (const tool of TOOL_NAMES) {
      const claim = claimFor({ tool, title: "the check" }, probe);
      expect(claim.length, tool).toBeGreaterThan(10);
      expect(claim, tool).not.toMatch(/\{(hits|where|detail|title)\}/);
    }
  });

  it("writes each claim from the tool's fixed message, in call order, and ticks it", async () => {
    const findings = await found();
    expect(findings.map((f) => [f.id, f.tool, f.origin, f.mark, f.proposedBy])).toEqual([
      ["f1", "key_uniqueness", "code", "verified", "code"],
      ["f2", "constant_column", "code", "verified", "code"],
    ]);
    expect(findings[0]).toMatchObject({ status: "proven", severity: "high", hits: 1 });
    expect(findings[0]?.claim).toBe(
      "1 row(s) repeat a key that should be unique, for example line 5, person_id: repeats the key of row 3.",
    );
    expect(findings[1]?.claim).toBe(
      'A column carries no information: every filled row holds "North" (people.site).',
    );
  });

  it("makes no finding of a passed check, or of spearman_bh, which feeds the analysis block", async () => {
    expect(outputs.get("c4")?.applicable).toBe(true);
    expect((await found()).map((f) => f.callId)).toEqual(["c1", "c2"]);
  });

  const interpretation = (over: Partial<Interpretation> = {}): Interpretation => ({
    id: "f1",
    meaning: "x",
    fix: null,
    relatedTo: [],
    ...over,
  });
  const columns = new Set(["person_id", "site", "age"]);
  const attach = (findings: Finding[], i: Interpretation, text: string, withheld = false) =>
    attachInterpretations(findings, {
      interpretations: [i],
      meanings: new Map([[i.id, { text, withheld }]]),
      columns,
    });

  it("attaches an AI interpretation without touching the claim", async () => {
    const findings = await found();
    const fix = { type: "review_rows", columns: ["person_id", "ghost"], detail: "Check both records." };
    const [first, second] = attach(
      findings,
      interpretation({ fix, relatedTo: ["f2", "f1", "f9"] }),
      "1 id is used twice, so counts of people are too high.",
    );
    expect(first).toMatchObject({
      claim: findings[0]?.claim,
      mark: "verified",
      meaning: "1 id is used twice, so counts of people are too high.",
      fix: { type: "review_rows", columns: ["person_id"], detail: "Check both records." },
      relatedTo: ["f2"],
    });
    expect(second).toEqual(findings[1]);
  });

  it("withholds an interpretation that failed grounding and still shows the finding", async () => {
    const findings = await found();
    const [first] = attach(
      findings,
      interpretation({ fix: { type: "drop_column", columns: ["site"] } }),
      WITHHELD,
      true,
    );
    expect(first).toMatchObject({
      status: "proven",
      mark: "verified",
      claim: findings[0]?.claim,
      meaning: WITHHELD,
    });
    expect(first?.fix).toBeUndefined();
  });

  it("keeps a fix only when it is one of the fixed fix types on real columns", async () => {
    const findings = await found();
    const fixOf = (fix: Interpretation["fix"]) => attach(findings, interpretation({ fix }), "ok")[0]?.fix;
    for (const type of FIX_TYPES) expect(fixOf({ type, columns: ["site"] })?.type).toBe(type);
    expect(fixOf({ type: "delete_everything", columns: ["site"] })).toBeUndefined();
    expect(fixOf({ type: "drop_column", columns: ["ghost"] })).toBeUndefined();
    expect(fixOf(null)).toBeUndefined();
  });
});
