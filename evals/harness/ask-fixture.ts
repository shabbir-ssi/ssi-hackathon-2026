import type { CubeDefinition } from "@/engine/cube/definition";
import { parseFile } from "@/engine/parse";
import { byTask, type Responder } from "./recorded";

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

/** The Ask key's task text and the answer writer's, as their system prompts say them. */
export const ASK_KEY_TASK = "Answer the question with exactly one SQLite SELECT";
export const WRITER_TASK = "Answer the question in one or two plain sentences";

export interface AskScript {
  /** The Ask key's queries, one per call in order (the last repeats). Default: total revenue. */
  sql?: string | string[];
  /** The Ask key says the question is outside the file, with this reason. */
  outside?: string;
  /** The writer's reply (default: "Revenue was {{r1.revenue}}."). */
  writer?: unknown;
}

/** Replies in order: each call takes the next one, and the last one repeats. */
function inTurn(replies: readonly unknown[]): Responder {
  let next = 0;
  return () => replies[Math.min(next++, replies.length - 1)];
}

function keyReplies(script: AskScript): unknown[] {
  if (script.outside !== undefined) return [{ outside: true, reason: script.outside }];
  const queries = script.sql ?? "SELECT SUM(amount) AS revenue FROM orders";
  return (Array.isArray(queries) ? queries : [queries]).map((sql) => ({ sql }));
}

export function askReplies(script: AskScript = {}): Responder {
  return byTask({
    [ASK_KEY_TASK]: inTurn(keyReplies(script)),
    [WRITER_TASK]: script.writer ?? { text: "Revenue was {{r1.revenue}}." },
  });
}
