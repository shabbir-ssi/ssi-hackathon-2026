import type { CubeDefinition } from "@/engine/cube/definition";
import { byTask, type Responder } from "./recorded";

/**
 * Recorded agent replies for an audit, keyed by each agent's task text. Specialists propose the first result
 * with hits in their area, so the pipeline exercises proposal → verification → skeptic → report for $0.
 */
function dataBlock(prompt: string, name: string): unknown {
  const start = prompt.indexOf(`<data name="${name}">\n`);
  if (start < 0) return null;
  const body = prompt.slice(start + name.length + 14, prompt.indexOf("\n</data>", start));
  return JSON.parse(body);
}

const proposeFirstHit: Responder = (turn) => {
  const results = (dataBlock(turn.prompt, "tool_results") ?? []) as { callId: string; hits: number }[];
  const first = results.find((r) => r.hits > 0);
  return {
    findings: first
      ? [{ callId: first.callId, claim: "{{hits}} items need a look here.", kind: "error" }]
      : [],
  };
};

export interface AuditScript {
  pack: string;
  confidence?: number;
  cube: CubeDefinition;
  extraCalls?: string[];
}

export function auditReplies(script: AuditScript): Responder {
  return byTask({
    "For every column listed in the data card": { columns: [] },
    "Decide which business domain": {
      pack: script.pack,
      confidence: script.confidence ?? 0.9,
      reasons: ["column names match"],
    },
    "Design a data cube": script.cube,
    "Plan the audit": {
      specialists: ["domain", "integrity", "statistics"],
      extraCalls: script.extraCalls ?? [],
      rationale: "Check the pack rules first.",
    },
    "Review the tool results": proposeFirstHit,
    "Act as a sceptical senior auditor": { verdicts: [] },
    "Write the audit report": {
      headline: "{{count.findings}} findings need attention.",
      summary: "The audit found {{count.findings}} verified problems; the most serious are listed first.",
      questions: [
        "Which vendors have duplicate payments?",
        "How long do we take to pay?",
        "What is spend by category?",
      ],
    },
  });
}

export const PAYABLES_CUBE: CubeDefinition = {
  table: "invoices",
  grain: "invoice_no",
  factType: "transaction",
  dimensions: [
    { name: "vendor", column: "vendor" },
    { name: "category", column: "category" },
  ],
  measures: [{ name: "spend", column: "amount", agg: "sum", additivity: "additive" }],
  metrics: [],
  groupingSets: [[], ["vendor"], ["category"]],
};
