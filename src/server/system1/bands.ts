import "server-only";
import { noul, topOption } from "./answers";
import { DOMAIN_PACK } from "./questions";
import type { S1Answers, S1Job } from "./types";

/**
 * Bands and thresholds (spec §5.10.5). A band comes from probabilities only: a Noul's value or the top option's
 * probability of a Choice (Jev's `confidence` is never read). The same functions band Jev's and Claude's
 * answers, so equal probabilities give an equal result (AC-33). `hand_off` is set by the judge, never here.
 */
export const NOUL_YES = 0.7;
export const NOUL_NO = 0.3;
export const CHOICE_ACT = 0.67;

/** The kind of request, which decides how its answers are read. Outcome follow-ups are column readings. */
export type RequestKind = "domain" | "column" | "outcome" | "applicability" | "claim" | "route";

export const JOB_OF: Record<RequestKind, S1Job> = {
  domain: "domain",
  column: "column",
  outcome: "column",
  applicability: "applicability",
  claim: "claim",
  route: "route",
};

/** One banded answer. `terminal` readings take no further call in the review band (`measures`, `applicability`, injection). */
export interface Reading {
  job: S1Job;
  subject: string;
  answer: string | boolean;
  probability: number;
  band: "act" | "review";
  terminal: boolean;
}

const reading = (job: S1Job, subject: string, rest: Omit<Reading, "job" | "subject">): Reading => ({
  job,
  subject,
  ...rest,
});

/** A three-band yes-or-no: ≥ 0.70 yes, ≤ 0.30 no, review between (answer leans to the nearer side). */
function yesNo(job: S1Job, subject: string, p: number, terminal = false): Reading {
  const act = p >= NOUL_YES || p <= NOUL_NO;
  return reading(job, subject, { answer: p >= 0.5, probability: p, band: act ? "act" : "review", terminal });
}

/** Column readings are `<column>.<reading>`; the injection screen uses the column id alone. */
export const readingSubject = (column: string, name: string) => `${column}.${name}`;

export function splitSubject(subject: string): { column: string; reading: string | null } {
  const dot = subject.lastIndexOf(".");
  return dot < 0
    ? { column: subject, reading: null }
    : { column: subject.slice(0, dot), reading: subject.slice(dot + 1) };
}

/** A Noul's value, or 0.5 (no information) when absent. */
const value = (a: S1Answers, id: string) => noul(a, id) ?? 0.5;
const NO_OPTION = { option: "ledger", probability: 0 };

/** Domain: act when `fits_supported` ≥ 0.70 and both orders pick the same option at ≥ 0.67, or when it is ≤ 0.30. */
function domainReadings(subject: string, a: S1Answers): Reading[] {
  const fits = value(a, "fits_supported");
  if (fits <= NOUL_NO)
    return [
      reading("domain", subject, { answer: "generic", probability: 1 - fits, band: "act", terminal: false }),
    ];
  const first = topOption(a.domain) ?? NO_OPTION;
  const second = topOption(a.domain_reversed) ?? NO_OPTION;
  const sure = Math.min(first.probability, second.probability) >= CHOICE_ACT;
  const act = fits >= NOUL_YES && first.option === second.option && sure;
  return [
    reading("domain", subject, {
      answer: DOMAIN_PACK[first.option as keyof typeof DOMAIN_PACK],
      probability: first.probability,
      band: act ? "act" : "review",
      terminal: false,
    }),
  ];
}

function choiceReading(subject: string, a: S1Answers, id: string, terminal: boolean): Reading | null {
  const top = topOption(a[id]);
  if (!top) return null;
  const band = top.probability >= CHOICE_ACT ? "act" : "review";
  return reading("column", subject, { answer: top.option, probability: top.probability, band, terminal });
}

/** Pack role: act on `has_role` ≥ 0.70 with the top role ≥ 0.67, or on `has_role` ≤ 0.30 (no pack role). */
function packRole(subject: string, a: S1Answers): Reading | null {
  const has = noul(a, "has_role");
  const top = topOption(a.role);
  if (has === null || top === null) return null;
  if (has <= NOUL_NO)
    return reading("column", subject, { answer: false, probability: has, band: "act", terminal: false });
  const act = has >= NOUL_YES && top.probability >= CHOICE_ACT;
  return reading("column", subject, {
    answer: top.option,
    probability: top.probability,
    band: act ? "act" : "review",
    terminal: false,
  });
}

const GENERAL: [question: string, name: string][] = [
  ["is_outcome", "outcome"],
  ["is_protected", "protected"],
  ["is_entity_id", "entity_id"],
  ["is_ordinal_scale", "ordinal_scale"],
  ["is_tenure", "tenure"],
];

/** Injection is not a three-band job: from 0.30 samples are withheld (answer yes), from 0.70 a Security item is raised. */
function injection(column: string, p: number): Reading {
  const settled = p >= NOUL_YES || p < NOUL_NO;
  return reading("injection", column, {
    answer: p >= NOUL_NO,
    probability: p,
    band: settled ? "act" : "review",
    terminal: true,
  });
}

function columnReadings(column: string, a: S1Answers): Reading[] {
  const out: (Reading | null)[] = [
    choiceReading(readingSubject(column, "measures"), a, "measures", true),
    packRole(readingSubject(column, "role"), a),
  ];
  for (const [question, name] of GENERAL) {
    const p = noul(a, question);
    if (p !== null) out.push(yesNo("column", readingSubject(column, name), p));
  }
  const inj = noul(a, "instruction_like");
  if (inj !== null) out.push(injection(column, inj));
  return out.filter((r): r is Reading => r !== null);
}

function outcomeReadings(column: string, a: S1Answers): Reading[] {
  const out = [choiceReading(readingSubject(column, "positive_value"), a, "positive_value", false)];
  const favourable = noul(a, "favourable");
  if (favourable !== null) out.push(yesNo("column", readingSubject(column, "favourable"), favourable));
  return out.filter((r): r is Reading => r !== null);
}

/** Claim: clear when `supported` ≥ 0.70 and the other two ≤ 0.30; flagged when `supported` ≤ 0.30 or either other ≥ 0.70. */
function claimReadings(subject: string, a: S1Answers): Reading[] {
  const s = value(a, "supported");
  const other = Math.max(value(a, "claims_cause"), value(a, "judges_person"));
  const clear = s >= NOUL_YES && other <= NOUL_NO;
  const flagged = s <= NOUL_NO || other >= NOUL_YES;
  const answer = clear || (!flagged && s >= 0.5 && other < 0.5);
  const band = clear || flagged ? "act" : "review";
  return [reading("claim", subject, { answer, probability: s, band, terminal: false })];
}

/**
 * Route: go when `changes_rules` ≤ 0.30, `one_person` ≤ 0.30, `answerable` ≥ 0.70 and `clear` ≥ 0.70; no go when
 * any of the four is confidently on the other side (that wins over an unsure one: both lead to the question
 * guard); review otherwise. The probability is the weakest "go" signal.
 */
function routeReadings(subject: string, a: S1Answers): Reading[] {
  // Compared on the Noul values themselves: 1 − 0.7 is not exactly 0.3 in floating point.
  const against = [value(a, "changes_rules"), value(a, "one_person")];
  const towards = [value(a, "answerable"), value(a, "clear")];
  const probability = Math.min(...against.map((p) => 1 - p), ...towards);
  const noGo = against.some((p) => p >= NOUL_YES) || towards.some((p) => p <= NOUL_NO);
  const allGo = against.every((p) => p <= NOUL_NO) && towards.every((p) => p >= NOUL_YES);
  const answer = allGo ? "go" : "no_go";
  return [
    reading("route", subject, {
      answer,
      probability,
      band: allGo || noGo ? "act" : "review",
      terminal: false,
    }),
  ];
}

const READERS: Record<RequestKind, (subject: string, a: S1Answers) => Reading[]> = {
  domain: domainReadings,
  column: columnReadings,
  outcome: outcomeReadings,
  applicability: (subject, a) => [yesNo("applicability", subject, value(a, "applies"), true)],
  claim: claimReadings,
  route: routeReadings,
};

/** Every banded reading of one request's answers. */
export const readings = (kind: RequestKind, subject: string, answers: S1Answers): Reading[] =>
  READERS[kind](subject, answers);

/** `band(job, answers)` (§5.10.1): `review` when any reading that may take a further call is unsure. */
export function band(kind: RequestKind, answers: S1Answers, subject = "subject"): "act" | "review" {
  return readings(kind, subject, answers).some((r) => r.band === "review" && !r.terminal) ? "review" : "act";
}
