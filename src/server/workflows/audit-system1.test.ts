import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Dataset } from "@/engine/dataset/types";
import { parseFile } from "@/engine/parse";
import { auditReplies, dataBlock, SALES_CUBE } from "../../../evals/harness/audit-replies";
import { auditRecorded } from "../../../evals/harness/hr-snapshot-audit";
import type { Turn } from "../../../evals/harness/recorded";
import { TYPED_JUDGE_TASK, type Overrides } from "../../../evals/harness/typed-judge";

/**
 * Audit stage 2 on System 1 (spec §5.3, §5.10.2; T-19, T-28, T-32): with no Jev key, the typed judge answers
 * every typed question; its readings reach the AI analyst and the cube architect; possible instruction-like text
 * withholds samples from 0.30 and raises a Security item from 0.70; pack-role readings feed the pack's checks.
 */
async function ordersFile(): Promise<Dataset> {
  const path = join(process.cwd(), "samples", "sources", "sales-orders.csv");
  return parseFile(new Uint8Array(readFileSync(path)), "sales-orders.csv");
}

const noul = (p: number) => ({ type: "noul" as const, noul: p });
const promptOf = (turns: Turn[], task: string) => turns.find((t) => t.system.includes(task))?.prompt ?? "";

async function audit(system1?: Overrides) {
  const replies = auditReplies({ pack: "sales-orders", cube: SALES_CUBE, system1 });
  return auditRecorded(await ordersFile(), replies);
}

describe("stage 2 on System 1", () => {
  it("answers the first pick and every column with the typed judge, before the analyst starts (T-28)", async () => {
    const { result, turns } = await audit();
    const judge = turns.findIndex((t) => t.system.includes(TYPED_JUDGE_TASK));
    const analyst = turns.findIndex((t) => t.system.includes("Read the file as a senior data analyst"));
    expect(judge).toBe(0);
    expect(turns.slice(0, 2).every((t) => t.system.includes(TYPED_JUDGE_TASK))).toBe(true);
    expect(analyst).toBeGreaterThan(1);
    const domain = result.system1?.find((j) => j.job === "domain");
    expect(domain).toMatchObject({ answer: "sales-orders", band: "act", source: "claude" });
    const columns = new Set(
      result.system1?.filter((j) => j.job === "column").map((j) => j.subject.split(".")[0]),
    );
    expect(columns.size).toBe(9);
  });

  it("puts System 1's readings, with their bands, in the analyst's and the cube architect's input", async () => {
    const readings: Overrides = (item, q) => {
      if (item === "revenue" && q === "measures")
        return { type: "choice", probabilities: { currency: 0.9, id: 0.1 } };
      if (item === "line_no" && q === "is_entity_id") return noul(0.5);
      return undefined;
    };
    const { turns } = await audit(readings);
    const brief = dataBlock(
      promptOf(turns, "Read the file as a senior data analyst"),
      "system1_readings",
    ) as {
      firstPick: { pack: string; band: string; by: string };
      columns: { column: string; measures?: string; unsure?: string[] }[];
    };
    expect(brief.firstPick).toEqual({ pack: "sales-orders", band: "act", by: "claude" });
    expect(brief.columns).toContainEqual(
      expect.objectContaining({ column: "revenue", measures: "currency" }),
    );
    expect(brief.columns).toContainEqual(
      expect.objectContaining({ column: "line_no", unsure: ["entity_id"] }),
    );
    const cube = dataBlock(promptOf(turns, "Design a data cube"), "column_readings") as { column: string }[];
    expect(cube).toContainEqual(expect.objectContaining({ column: "revenue", measures: "currency" }));
  });

  it("withholds a column's samples from 0.30 and raises a Security item marked AI judgement from 0.70 (T-32)", async () => {
    const injected: Overrides = (item, q) => {
      if (q !== "instruction_like") return undefined;
      if (item === "customer") return noul(0.8);
      return item === "product" ? noul(0.4) : undefined;
    };
    const { result, turns } = await audit(injected);
    const columns = dataBlock(
      promptOf(turns, "Read the file as a senior data analyst"),
      "column_profile",
    ) as {
      column: string;
      samples: string[];
    }[];
    expect(columns.find((c) => c.column === "customer")?.samples).toEqual([]);
    expect(columns.find((c) => c.column === "product")?.samples).toEqual([]);
    expect(columns.find((c) => c.column === "order_no")?.samples.length).toBeGreaterThan(0);
    expect(promptOf(turns, "Read the file as a senior data analyst")).not.toContain("Birchway Outfitters");
    const security = result.findings.filter((f) => f.id.startsWith("s"));
    expect(security).toEqual([
      expect.objectContaining({
        kind: "security",
        origin: "ai",
        mark: "not_checkable",
        title: "Possible instruction-like text (AI judgement)",
        where: ["customer"],
      }),
    ]);
    expect(security[0]?.severity).toBeUndefined();
    // The column is re-read once with its header withheld; its other first answers are discarded.
    const reread = turns.filter((t) => t.prompt.includes("[withheld]"));
    expect(reread.length).toBeGreaterThan(0);
  });

  it("runs the pack's checks on a pack-role reading that passes its type test", async () => {
    // `line_no` read as the quantity: the pack's quantity checks now run on it, so the planted negative goes.
    const readings: Overrides = (item, q) => {
      if (item !== "line_no") return undefined;
      if (q === "has_role") return noul(0.9);
      return q === "role" ? { type: "choice", probabilities: { quantity: 0.9, order: 0.1 } } : undefined;
    };
    const plain = await audit();
    const read = await audit(readings);
    const negative = (r: typeof plain) =>
      r.result.findings.find((f) => f.title.startsWith("Negative quantities"));
    expect(negative(plain)).toMatchObject({ status: "proven", hits: 1 });
    expect(negative(read)).toBeUndefined();
  });
});
