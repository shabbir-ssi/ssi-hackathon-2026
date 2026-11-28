import { dataBlock } from "./audit-replies";
import type { Turn } from "./recorded";

/**
 * Recorded replies for the typed judge (System 1's Claude answerer), so audits and questions on recorded agents
 * run stage 2, the applicability labels, the claim check and the Ask router for $0. By default the replies change
 * nothing code would otherwise decide: the domain is the scripted first pick, no column reading acts on a type or
 * a role, nothing looks like an instruction, every claim is supported, no applicability label is given, and every
 * question routes "go". `overrides` changes single answers by item id and question id.
 */
export const TYPED_JUDGE_TASK = "Answer each question in the request about its state";

type Question = { type: "choice"; criteria: Record<string, unknown> } | { type: "noul" };
interface Item {
  id: string;
  questions: Record<string, Question>;
}

export type Answer =
  { type: "choice"; probabilities: Record<string, number> } | { type: "noul"; noul: number };
export type Overrides = (itemId: string, questionId: string) => Answer | undefined;

const OPTION_OF: Record<string, string> = { ledger: "ledger", "sales-orders": "sales_orders", hr: "hr" };

/** Nouls whose neutral answer is "yes": a supported claim, an answerable and clear question. */
const YES = new Set(["supported", "answerable", "clear"]);
/** Nouls left in the review band: no label for applicability. */
const UNSURE = new Set(["applies"]);

function spread(options: string[], top: string | undefined, p: number): Answer {
  if (!top || !options.includes(top)) {
    return { type: "choice", probabilities: Object.fromEntries(options.map((o) => [o, 1 / options.length])) };
  }
  const rest = (1 - p) / Math.max(options.length - 1, 1);
  return { type: "choice", probabilities: Object.fromEntries(options.map((o) => [o, o === top ? p : rest])) };
}

function neutral(id: string, q: Question, domain: { pack: string; confidence: number }): Answer {
  if (q.type === "choice") {
    const options = Object.keys(q.criteria);
    const isDomain = id === "domain" || id === "domain_reversed";
    return spread(options, isDomain ? OPTION_OF[domain.pack] : undefined, Math.max(domain.confidence, 0.34));
  }
  if (id === "fits_supported") return { type: "noul", noul: domain.pack === "generic" ? 0.05 : 0.9 };
  if (id === "instruction_like") return { type: "noul", noul: 0 };
  if (YES.has(id)) return { type: "noul", noul: 0.9 };
  return { type: "noul", noul: UNSURE.has(id) ? 0.5 : 0.1 };
}

export function typedJudgeReply(domain: { pack: string; confidence: number }, overrides?: Overrides) {
  return (turn: Turn) => {
    const request = dataBlock(turn.prompt, "request") as { items: Item[] } | null;
    return {
      items: (request?.items ?? []).map((item) => ({
        id: item.id,
        answers: Object.fromEntries(
          Object.entries(item.questions).map(([qid, q]) => [
            qid,
            overrides?.(item.id, qid) ?? neutral(qid, q, domain),
          ]),
        ),
      })),
    };
  };
}
