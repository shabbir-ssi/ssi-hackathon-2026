import type { CubeDefinition } from "@/engine/cube/definition";
import { byTask, type Responder } from "./recorded";
import { TYPED_JUDGE_TASK, typedJudgeReply, type Overrides } from "./typed-judge";

/**
 * Recorded agent replies for an audit, keyed by each agent's task text. The analyst gives the scripted
 * reading, the specialists interpret every finding they are shown, and the reporter uses placeholders only,
 * so the pipeline exercises reading → verification → interpretation → skeptic → report for $0.
 */
export function dataBlock(prompt: string, name: string): unknown {
  const start = prompt.indexOf(`<data name="${name}">\n`);
  if (start < 0) return null;
  const body = prompt.slice(start + name.length + 14, prompt.indexOf("\n</data>", start));
  return JSON.parse(body);
}

/** What a recorded analyst says; every part is optional so a script states only what its test needs. */
export interface AnalystScript {
  reasons?: string[];
  roles?: {
    role: string;
    column: string;
    reason: string;
    positive?: string | null;
    polarity?: "favourable" | "adverse" | null;
  }[];
  findings?: { statement: string; call: { tool: string; args: Record<string, unknown> } | null }[];
  notes?: { text: string; about?: string | null }[];
  packRoles?: { role: string; column: string }[];
  analysis?: InsightScript[];
  insights?: InsightScript[];
  trends?: InsightScript[];
  questions?: string[];
}

export interface InsightScript {
  text: string;
  facts: string[];
}

/** Five items citing facts every fact book has, so a recorded audit always gives each list its minimum. */
export const BASIC_ITEMS: InsightScript[] = [
  { text: "The file holds {{file.rows}} rows.", facts: ["file.rows"] },
  { text: "It has {{file.columns}} columns.", facts: ["file.columns"] },
  { text: "{{file.empty_cells}} cells are empty.", facts: ["file.empty_cells"] },
  { text: "Empty cells are {{file.empty_pct}} percent of the file.", facts: ["file.empty_pct"] },
  { text: "Each row is read as one record.", facts: ["file.rows"] },
];

export const ANALYST_QUESTIONS = [
  "Which values appear most often?",
  "What is the total by category?",
  "Which column has the most empty cells?",
];

/** The analyst's three lists and questions when a script states none. */
const READING_DEFAULTS = {
  packRoles: [],
  analysis: BASIC_ITEMS,
  insights: BASIC_ITEMS,
  trends: BASIC_ITEMS,
  questions: ANALYST_QUESTIONS,
};

export function analystReply(pack: string, script: AnalystScript = {}) {
  const { reasons, roles = [], findings = [], notes = [], ...lists } = script;
  return {
    domain: { pack, reasons: reasons ?? ["The column names match this kind of file."] },
    ...READING_DEFAULTS,
    ...lists,
    roles: roles.map((r) => ({ positive: null, polarity: null, ...r })),
    findings,
    notes: notes.map((n) => ({ about: null, ...n })),
  };
}

const interpretEach: Responder = (turn) => {
  const findings = (dataBlock(turn.prompt, "findings") ?? []) as { id: string }[];
  return {
    interpretations: findings.map((f) => ({
      id: f.id,
      meaning: "{{hits}} items need a look before this data is used.",
      fix: null,
      relatedTo: [],
    })),
  };
};

export const REPORT_REPLY = {
  headline: "{{count.findings}} findings need attention.",
  summary: "The audit found {{count.findings}} verified problems; the most serious are listed first.",
  cleanBill: "Code ran {{coverage.checks}} checks and {{coverage.passed}} of them found nothing.",
  analysis: "The file holds {{analysis.rows}} rows in {{analysis.columns}} columns.",
};

/** The cube architect's reply: a set, each cube named (cube_1, …) and given a subject when the fixture has none. */
export function cubeSet(...cubes: CubeDefinition[]) {
  return {
    cubes: cubes.map((c, i) => ({ name: `cube_${i + 1}`, subject: `Recorded cube ${i + 1}`, ...c })),
  };
}

export interface AuditScript {
  /** System 1's first pick (the typed judge answers it in recorded runs); `confidence` is its top probability. */
  pack: string;
  confidence?: number;
  /** The cube architect's one cube (wrapped as a set of one); `cubes` gives a whole set instead. */
  cube: CubeDefinition;
  cubes?: CubeDefinition[];
  /** The AI analyst's domain; the first pick when omitted. */
  verdict?: string;
  analyst?: AnalystScript;
  /** Replies for agents a plain audit never calls (the "restate without the number" retry), by task text. */
  extra?: Record<string, unknown>;
  /** Single typed-judge answers to change, by item id and question id. */
  system1?: Overrides;
}

export function auditReplies(script: AuditScript): Responder {
  return byTask({
    [TYPED_JUDGE_TASK]: typedJudgeReply(
      { pack: script.pack, confidence: script.confidence ?? 0.9 },
      script.system1,
    ),
    "Design a data cube": cubeSet(...(script.cubes ?? [script.cube])),
    "Read the file as a senior data analyst": analystReply(script.verdict ?? script.pack, script.analyst),
    "Explain the verified findings": interpretEach,
    "Act as a sceptical senior auditor": { verdicts: [] },
    "Write the audit report": REPORT_REPLY,
    ...script.extra,
  });
}

/** For the generated sales-orders sample source (`samples/sources/sales-orders.csv`). */
export const SALES_CUBE: CubeDefinition = {
  table: "sales-orders",
  grain: "order_no, line_no",
  factType: "transaction",
  dimensions: [
    { name: "customer", column: "customer" },
    { name: "product", column: "product" },
  ],
  measures: [{ name: "revenue", column: "revenue", agg: "sum", additivity: "additive" }],
  metrics: [],
  groupingSets: [[], ["customer"], ["product"]],
};
