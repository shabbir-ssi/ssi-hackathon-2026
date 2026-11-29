import { describe, expect, it } from "vitest";
import { parseFile } from "@/engine/parse";
import { getPack, runPackAvailable } from "@/packs";
import { askReplies } from "../../../evals/harness/ask-fixture";
import { recordedModels } from "../../../evals/harness/recorded";
import { createCaller } from "../ai/provider";
import { CAPS, RunBudget } from "../budget/run-budget";
import { askPipeline } from "./ask";
import { auditRules, rulesForSql } from "./ask-rules";

/** Audit-rule questions (spec §5.3 answer types): key 1 names the pack's rule, key 2 writes SQL from its definition. */
const rows = [
  "entry_no,line_no,posting_date,account,debit,credit,posted_by",
  ...Array.from({ length: 298 }, (_, i) => {
    const entry = `JE${String(Math.floor(i / 2) + 1).padStart(3, "0")}`;
    return `${entry},${(i % 2) + 1},2026-03-0${(i % 5) + 1},${i % 2 ? "2100" : "6100"},${i % 2 ? 0 : 100},${i % 2 ? 100 : 0},${i % 3 ? "pdiaz" : "amy"}`;
  }),
  "JE900,1,2026-03-03,9999,500,0,zz_temp",
  "JE900,2,2026-03-03,2100,0,500,zz_temp",
].join("\n");
const dataset = await parseFile(new TextEncoder().encode(rows), "journal.csv");
const [table] = dataset.tables;
if (!table) throw new Error("no table");
const rules = auditRules(runPackAvailable(getPack("ledger"), dataset, table.id, "2026-11-28"), table);
const unusual = rules.find((r) => r.title.startsWith("Unusual users"));

describe("audit rules for Ask", () => {
  it("words each rule over the file's own columns, with the record id first", () => {
    expect(unusual).toMatchObject({
      columns: ["entry_no", "posted_by"],
      definition: "rows whose posted_by value appears on fewer than 1% of all rows",
    });
    expect(rulesForSql(rules).map((r) => r.title)).not.toContain(
      "First-digit (Benford) screen — common practice, not proof",
    );
  });

  it("answers 'posted by an unusual user' with the entries, verified by two keys", async () => {
    const models = recordedModels(
      askReplies({
        plan: { kind: "rule", target: unusual?.id ?? "" },
        sql: `SELECT DISTINCT entry_no, posted_by FROM ${table.id} WHERE posted_by IN (SELECT posted_by FROM ${table.id} GROUP BY posted_by HAVING COUNT(*) < 0.01 * (SELECT COUNT(*) FROM ${table.id}))`,
      }),
    );
    const call = createCaller({ models, budget: new RunBudget(CAPS.question) });
    const answer = await askPipeline(call, {
      question: "Which journal entries were posted by an unusual user?",
      dataset,
      table,
      cubes: [],
      metrics: [],
      privacy: false,
      rules,
    });
    expect(answer.verifiedBy).toBe("two_keys");
    expect(answer.result?.rows).toEqual([{ entry_no: "JE900", posted_by: "zz_temp" }]);
    expect(answer.interpretation).toEqual({ rule: "Unusual users (under 1% of lines)" });
    const sqlTurn = models.turns.find((t) => t.system.includes("Write exactly one SQLite SELECT"));
    expect(sqlTurn?.prompt).toContain("appears on fewer than 1% of all rows");
  });
});
