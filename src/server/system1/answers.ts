import "server-only";
import { z } from "zod";
import type { S1Answer, S1Answers, S1Request } from "./types";

/**
 * One schema for both answerers (spec §5.10.1, AC-33). `s1Answers` is the Zod form of `S1Answers`; any other
 * field a reply carries (Jev's `choice` and `confidence`) is dropped. `conform` then checks the answers
 * against the request they answer and renormalises a Choice whose probabilities do not sum to 1.
 */
const probability = z.number().min(0).max(1);

export const s1Answer = z.discriminatedUnion("type", [
  z.object({ type: z.literal("choice"), probabilities: z.record(z.string(), probability) }),
  z.object({ type: z.literal("noul"), noul: probability }),
]);

export const s1Answers = z.record(z.string(), s1Answer);

export type Conformed = { ok: true; answers: S1Answers } | { ok: false; error: string };

function conformChoice(options: string[], probabilities: Record<string, number>): S1Answer | string {
  const unknown = Object.keys(probabilities).filter((k) => !options.includes(k));
  if (unknown.length > 0) return `unknown option ${unknown[0]}`;
  const total = options.reduce((sum, o) => sum + (probabilities[o] ?? 0), 0);
  if (total <= 0) return "every option has probability 0";
  return {
    type: "choice",
    probabilities: Object.fromEntries(options.map((o) => [o, (probabilities[o] ?? 0) / total])),
  };
}

/** Validates a reply's answers against `s1Answers` and the request: every question answered, with its own type. */
export function conform(request: S1Request, raw: unknown): Conformed {
  const parsed = s1Answers.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "invalid answers" };
  const answers: S1Answers = {};
  for (const [id, question] of Object.entries(request.questions)) {
    const answer = parsed.data[id];
    if (!answer) return { ok: false, error: `no answer for ${id}` };
    if (answer.type !== question.type) return { ok: false, error: `${id} answered as a ${answer.type}` };
    if (answer.type === "noul" || question.type === "noul") {
      answers[id] = answer;
      continue;
    }
    const choice = conformChoice(Object.keys(question.criteria), answer.probabilities);
    if (typeof choice === "string") return { ok: false, error: `${id}: ${choice}` };
    answers[id] = choice;
  }
  return { ok: true, answers };
}

/** The top option of a Choice (ties go to the first option listed), and its probability. */
export function topOption(answer: S1Answer | undefined): { option: string; probability: number } | null {
  if (answer?.type !== "choice") return null;
  let best: { option: string; probability: number } | null = null;
  for (const [option, p] of Object.entries(answer.probabilities)) {
    if (best === null || p > best.probability) best = { option, probability: p };
  }
  return best;
}

/** A Noul's value, or null when the question was not asked or not answered as a Noul. */
export function noul(answers: S1Answers, id: string): number | null {
  const answer = answers[id];
  return answer?.type === "noul" ? answer.noul : null;
}
