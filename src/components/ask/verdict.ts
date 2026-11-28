import type { Answer } from "@/server/workflows/ask";

const BASE: Record<Answer["verifiedBy"], string> = {
  two_keys: "Verified by two keys",
  one_path: "Verified by one path",
  refused: "Refused",
  not_answerable: "Needs more",
};

const PATH: Record<NonNullable<Answer["path"]>, string> = { plan: "metric plan", sql: "SQL query" };

/**
 * Which key a one-path answer came from. Answers cached before `path` existed fall back to their method:
 * SQL answers say so in `interpretation.method`; everything else came from the metric plan.
 */
export function onePath(answer: Pick<Answer, "verifiedBy" | "path" | "interpretation">): Answer["path"] {
  if (answer.verifiedBy !== "one_path") return undefined;
  return answer.path ?? (answer.interpretation.method?.startsWith("SQL") ? "sql" : "plan");
}

/** The verdict badge text, e.g. "Verified by one path (SQL query)". */
export function verdictLabel(answer: Pick<Answer, "verifiedBy" | "path" | "interpretation">): string {
  const path = onePath(answer);
  return path ? `${BASE[answer.verifiedBy]} (${PATH[path]})` : BASE[answer.verifiedBy];
}

/**
 * The route chip (spec §5.6): what System 1's router decided and who answered it. Null for answers without a
 * router judgement (cached before the router, or a question code refused first).
 */
export function routeLabel(answer: Pick<Answer, "route">): string | null {
  const j = answer.route?.[0];
  if (!j) return null;
  const by = j.source === "jev" ? "Jev" : "Claude";
  if (j.band === "act" && j.answer === "go") return `Router: go, straight to the two keys · by ${by}`;
  const what = j.band === "act" ? "no go" : "unsure";
  return `Router: ${what}, checked by the question guard · by ${by}`;
}
