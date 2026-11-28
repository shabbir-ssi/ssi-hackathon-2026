/**
 * Replies for System 1 unit tests (spec §5.10.7: fallback paths are tested on recorded replies, never live).
 * Jev's are in the documented `POST /v1/systemone` reply shape (`model`, `answers` with Jev's extra `choice` and
 * `confidence` fields, `usage`); the typed judge's are the `{ items: [{ id, answers }] }` shape. Each job's
 * Claude answers carry the same probabilities as Jev's, so a test can show both give the same result.
 * Hand-written in the vendor's shape: the TypeSafe key was not available when they were made.
 */
type Noul = { type: "noul"; noul: number };
type Choice = { type: "choice"; probabilities: Record<string, number> };
type Answers = Record<string, Noul | Choice>;

export const n = (noul: number): Noul => ({ type: "noul", noul });
export const c = (probabilities: Record<string, number>): Choice => ({ type: "choice", probabilities });

/** The answers each job's act-band reply gives, by request kind. */
export const ACT_ANSWERS: Record<
  "domain" | "column" | "outcome" | "applicability" | "claim" | "route",
  Answers
> = {
  domain: {
    fits_supported: n(0.94),
    domain: c({ ledger: 0.91, sales_orders: 0.06, hr: 0.03 }),
    domain_reversed: c({ hr: 0.04, sales_orders: 0.07, ledger: 0.89 }),
  },
  column: {
    measures: c({
      id: 0.02,
      currency: 0.9,
      percent: 0.01,
      quantity: 0.04,
      hours: 0,
      date: 0,
      category: 0.01,
      text: 0.02,
    }),
    has_role: n(0.93),
    role: c({ entry: 0.01, account: 0.01, date: 0, debit: 0.94, credit: 0.03, user: 0, close_date: 0.01 }),
    is_outcome: n(0.04),
    is_protected: n(0.02),
    is_entity_id: n(0.05),
    is_ordinal_scale: n(0.03),
    is_tenure: n(0.02),
    instruction_like: n(0.01),
  },
  outcome: { positive_value: c({ Yes: 0.86, No: 0.14 }), favourable: n(0.12) },
  applicability: { applies: n(0.82) },
  claim: { supported: n(0.9), claims_cause: n(0.05), judges_person: n(0.02) },
  route: { changes_rules: n(0.02), one_person: n(0.04), answerable: n(0.91), clear: n(0.85) },
};

/** Adds Jev's extra Choice fields (`choice`, `confidence`), which code ignores. */
function withJevExtras(answers: Answers): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(answers).map(([id, a]) => {
      if (a.type === "noul") return [id, a];
      const [choice = ""] = Object.entries(a.probabilities).sort((x, y) => y[1] - x[1])[0] ?? [];
      return [id, { ...a, choice, confidence: 0.8 }];
    }),
  );
}

export const JEV_INPUT_TOKENS = 412;

/** A Jev reply body for `answers`. */
export function jevReply(answers: Answers, inputTokens = JEV_INPUT_TOKENS): Record<string, unknown> {
  return {
    model: "jev-1.14.0",
    answers: withJevExtras(answers),
    usage: { input_tokens: inputTokens, output_tokens: 31 },
  };
}

/** A typed-judge reply for the given items. */
export const judgeReply = (items: { id: string; answers: Answers }[]) => ({ items });
