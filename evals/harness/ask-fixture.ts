import type { CubeDefinition } from "@/engine/cube/definition";
import { parseFile } from "@/engine/parse";
import { byTask, type Responder } from "./recorded";
import { TYPED_JUDGE_TASK, typedJudgeReply, type Overrides } from "./typed-judge";

/** A small orders file, its cube and recorded Ask replies, shared by the Ask tests and the golden Q&A eval. */
export const ORDERS_CSV = [
  "order_id,customer_name,region,order_date,amount",
  "O1,Ana Ortiz,North,2026-01-05,100",
  "O2,Ben Cho,North,2026-02-03,150",
  "O3,Cara Diaz,South,2026-02-10,80",
  "O4,Dev Rao,South,2026-03-02,120",
  "O5,Eli Park,East,2026-03-15,60",
  "O6,Fay Lin,North,2026-04-01,200",
  "O7,Gus Moe,East,2026-05-06,90",
  "O8,Hal Ng,South,2026-06-09,140",
].join("\n");

export const ORDERS_CUBE: CubeDefinition = {
  table: "orders",
  grain: "order_id",
  factType: "transaction",
  dimensions: [
    { name: "region", column: "region" },
    { name: "order_date", column: "order_date" },
  ],
  measures: [
    { name: "revenue", column: "amount", agg: "sum", additivity: "additive" },
    { name: "orders", column: "order_id", agg: "count", additivity: "additive" },
  ],
  metrics: [{ name: "avg_order", formula: "revenue / orders", parts: ["revenue", "orders"] }],
  groupingSets: [[], ["region"]],
};

export const ordersDataset = () => parseFile(new TextEncoder().encode(ORDERS_CSV), "orders.csv");

const plan = (overrides: Record<string, unknown>) => ({
  kind: "cube",
  cube: null,
  target: "revenue",
  groupBy: [],
  filters: [],
  order: null,
  limit: null,
  over: null,
  missing: [],
  ...overrides,
});

export interface AskScript {
  guard?: unknown;
  plan?: Record<string, unknown>;
  sql?: string;
  arbiter?: unknown;
  /** Router answers to change (item "question"); by default the router says "go". */
  router?: Overrides;
}

/**
 * A scripted guard that clarifies or refuses stands for a question the router would not send straight to the
 * keys: its recorded router answer is then "not clear" (a confident "no go"), so the guard runs as it would live.
 */
function routerFor(script: AskScript): Overrides | undefined {
  const decision = (script.guard as { decision?: string } | undefined)?.decision;
  if (!decision || decision === "ok") return undefined;
  return (_item, question) => (question === "clear" ? { type: "noul", noul: 0.1 } : undefined);
}

export function askReplies(script: AskScript = {}): Responder {
  return byTask({
    [TYPED_JUDGE_TASK]: typedJudgeReply(
      { pack: "generic", confidence: 0.9 },
      script.router ?? routerFor(script),
    ),
    "Decide how to handle a question": script.guard ?? {
      decision: "ok",
      reason: "answerable",
      clarify: null,
      alternative: null,
    },
    "Translate the question into a metric plan": plan(script.plan ?? {}),
    "Write exactly one SQLite SELECT": { sql: script.sql ?? "SELECT SUM(amount) AS revenue FROM orders" },
    "Two independent methods answered": script.arbiter ?? {
      outcome: "plan",
      reason: "The SQL ignored the region filter.",
      clarify: null,
    },
    "Answer the question in one or two plain sentences": { text: "Revenue was {{r1.revenue}}." },
  });
}
