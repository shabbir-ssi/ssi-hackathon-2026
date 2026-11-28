import type { AuditResult } from "@/server/workflows/audit";
import { NODES, type GraphNode } from "@/server/workflows/graph";
import { planCounts } from "./summary-data";
import type { StepRow } from "./types";

/**
 * Joins the audit graph (graph.ts, the single source of node order, labels, kinds and tiers) to what this
 * run actually did: the model calls in `steps` and the code results in the audit. Every number here is
 * counted by code from the result data; nothing is estimated.
 */
export type NodeState = "ok" | "retried" | "failed" | "skipped";

export interface FlowNode {
  id: string;
  label: string;
  fullLabel: string;
  kind: GraphNode["kind"];
  tier: GraphNode["model"] | null;
  calls: number;
  failures: number;
  escalated: boolean;
  models: string[];
  ms: number;
  tokens: number;
  costUsd: number;
  state: NodeState;
  fact: string;
  detail: string;
}

/** "Specialists (domain, integrity, …)" → "Specialists"; the full label stays in the popover. */
export const shortLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, "");

const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

export function reviewCounts(audit: AuditResult) {
  const bySkeptic = (f: AuditResult["findings"][number]) => f.reason?.startsWith("skeptic:") ?? false;
  const rejected = audit.findings.filter((f) => f.status === "rejected");
  const skepticRejected = rejected.filter(bySkeptic).length;
  return {
    proposed: audit.findings.length,
    proposedByAgents: audit.findings.filter((f) => f.proposedBy !== "code").length,
    proven: audit.findings.length - rejected.length,
    verifierRejected: rejected.length - skepticRejected,
    skepticRejected,
    lowered: audit.findings.filter((f) => f.reason?.startsWith("skeptic lowered") ?? false).length,
  };
}

export function profileTotals(audit: AuditResult) {
  const tables = audit.profile.tables;
  return {
    tables: tables.length,
    rows: tables.reduce((n, t) => n + t.rows, 0),
    columns: tables.reduce((n, t) => n + t.columns, 0),
  };
}

const flaggedCalls = (audit: AuditResult) => planCounts(audit.plan).flagged;
const aiResults = (audit: AuditResult) => audit.findings.filter((f) => f.origin === "ai").length;

/** One fact per node from code results only: a short form for the strip and, where it differs, the full one. */
type Fact = [short: string, full?: string];

const FACTS: Record<string, (audit: AuditResult) => Fact> = {
  parse: (a) => [
    plural(profileTotals(a).rows, "row"),
    `${plural(profileTotals(a).rows, "row")} read in the browser`,
  ],
  semantic_typer: (a) => [
    `${profileTotals(a).columns} typed`,
    `${plural(profileTotals(a).columns, "column")} typed`,
  ],
  profile: (a) => [
    plural(profileTotals(a).columns, "column"),
    `${plural(profileTotals(a).columns, "column")} profiled`,
  ],
  domain_classifier: (a) => [
    `${a.domain.confidence.toFixed(2)} sure`,
    `${a.domain.label}, confidence ${a.domain.confidence.toFixed(2)}`,
  ],
  cube_architect: (a) => [plural(a.cube.attempts.length, "design")],
  cube_builder: (a) =>
    a.cube.status === "built" ? ["Ties out", "Built and tied out to the source"] : ["Did not tie out"],
  tools: (a) => [
    `${flaggedCalls(a)} flagged`,
    `${flaggedCalls(a)} of ${plural(planCounts(a.plan).run, "check")} flagged`,
  ],
  ai_analyst: (a) => [
    `${aiResults(a)} stated`,
    `${plural(aiResults(a), "finding")} stated, each checked by code`,
  ],
  specialist: (a) => [
    `${reviewCounts(a).proposedByAgents} proposed`,
    `${plural(reviewCounts(a).proposedByAgents, "finding")} proposed`,
  ],
  verifier: (a) => {
    const r = reviewCounts(a);
    return [
      `${r.verifierRejected} rejected`,
      `${r.verifierRejected} rejected, ${r.proposed - r.verifierRejected} re-run and kept`,
    ];
  },
  skeptic: (a) => {
    const r = reviewCounts(a);
    return [`${r.skepticRejected} rejected`, `${r.skepticRejected} rejected, ${r.lowered} lowered`];
  },
  reporter: (a) => [
    plural(a.report.numbers, "number"),
    `${plural(a.report.numbers, "number")} cited in the summary`,
  ],
  grounding: (a) => [
    `${a.report.traced}/${a.report.numbers} traced`,
    `${a.report.traced} of ${a.report.numbers} numbers traced to code`,
  ],
};

function agentState(calls: StepRow[]): NodeState {
  if (calls.length === 0) return "skipped";
  const failures = calls.filter((c) => !c.ok).length;
  if (failures === 0) return "ok";
  return calls.at(-1)?.ok ? "retried" : "failed";
}

function codeState(node: GraphNode, audit: AuditResult): NodeState {
  if (node.id === "cube_builder") {
    if (audit.cube.status === "failed") return "failed";
    return audit.cube.attempts.length > 1 ? "retried" : "ok";
  }
  if (node.id === "grounding" && audit.report.traced < audit.report.numbers) return "retried";
  return "ok";
}

function joinNode(node: GraphNode, steps: StepRow[], audit: AuditResult): FlowNode {
  const [fact, detail] = FACTS[node.id]?.(audit) ?? [""];
  const calls = steps.filter((s) => s.agent === node.id && s.model !== null);
  const sum = (pick: (s: StepRow) => number) => calls.reduce((n, s) => n + pick(s), 0);
  const tier = node.model ?? null;
  return {
    id: node.id,
    label: shortLabel(node.label),
    fullLabel: node.label,
    kind: node.kind,
    tier,
    calls: calls.length,
    failures: calls.filter((c) => !c.ok).length,
    escalated: calls.some((c) => c.tier !== null && tier !== null && c.tier !== tier),
    models: [...new Set(calls.map((c) => c.model ?? ""))].filter(Boolean),
    ms: sum((s) => s.ms),
    tokens: sum((s) => s.tokensIn + s.tokensOut),
    costUsd: sum((s) => s.costUsd),
    state: node.kind === "agent" ? agentState(calls) : codeState(node, audit),
    fact,
    detail: detail ?? fact,
  };
}

/** The audit flow in execution order (graph.ts order), each node joined to this run's data. */
export function auditFlow(steps: StepRow[], audit: AuditResult): FlowNode[] {
  return NODES.filter((n) => n.flow === "audit").map((n) => joinNode(n, steps, audit));
}

/** The screen-reader summary of the whole flow. */
export function flowSummary(nodes: FlowNode[]): string {
  const agents = nodes.filter((n) => n.kind === "agent").length;
  const flagged = nodes.filter((n) => n.state === "retried" || n.state === "failed");
  const issues = flagged.length
    ? `${flagged.map((n) => `${n.label} ${n.state}`).join(", ")}.`
    : "Every step succeeded.";
  return `How this audit ran, ${nodes.length} steps in order: ${agents} by AI agents, ${nodes.length - agents} by tested code. ${issues}`;
}
