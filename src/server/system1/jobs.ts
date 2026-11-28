import "server-only";
import type { Cell } from "@/engine/dataset/types";
import type { ColumnProfile } from "@/engine/profile/column";
import { NOUL_NO, NOUL_YES, splitSubject } from "./bands";
import { judgeStage, type System1 } from "./judge";
import type { FirstPick } from "./pack-roles";
import {
  applicabilityRequest,
  claimRequest,
  columnBrief,
  columnRequest,
  domainRequest,
  outcomeRequest,
  routeRequest,
  withheldBrief,
  type ColumnBrief,
  type PreconditionCheck,
} from "./questions";
import type { S1Item, S1Judgement } from "./types";

/**
 * The six typed decisions (spec §5.2, §5.10), each returning `S1Judgement[]`. Later steps wire them into the
 * audit (stages 2, 4, 5, 6) and Ask. Column readings carry the subject `<column>.<reading>`; the injection
 * screen and the other jobs carry the plain subject.
 */
export interface ColumnInput {
  id: string;
  profile: ColumnProfile;
  values: readonly Cell[];
}

/** Audit stage 2: the domain first pick from headers and types only. Subject: the table id. */
export function judgeDomain(
  s1: System1,
  table: string,
  columns: readonly { header: string; physical: string }[],
): Promise<S1Judgement[]> {
  return judgeStage(s1, "domain", [{ id: table, request: domainRequest(columns) }]);
}

const briefItems = (pick: FirstPick, columns: readonly ColumnInput[]) =>
  columns.flatMap((c): (S1Item & { brief: ColumnBrief })[] => {
    const brief = columnBrief(c.profile, c.values);
    return brief ? [{ id: c.id, brief, request: columnRequest(pick, brief) }] : [];
  });

/** The injection judgements that withhold a column's samples (from 0.30). */
export const screenInjection = (judgements: readonly S1Judgement[]): S1Judgement[] =>
  judgements.filter((j) => j.job === "injection" && j.probability >= NOUL_NO);

/** From 0.70 a Security item marked "AI judgement" is also raised (AC-32). */
export const raisesSecurityItem = (j: S1Judgement) => j.job === "injection" && j.probability >= NOUL_YES;

/**
 * Audit stage 2 (and 4): one request per column that is not special-category. A column whose
 * `instruction_like` reaches 0.30 has its other answers discarded and is re-read once with the header withheld
 * and no samples; its injection judgement is kept from the first reading.
 */
export async function judgeColumns(
  s1: System1,
  pick: FirstPick,
  columns: readonly ColumnInput[],
): Promise<S1Judgement[]> {
  const items = briefItems(pick, columns);
  const first = await judgeStage(s1, "column", items);
  const suspect = new Set(screenInjection(first).map((j) => j.subject));
  if (suspect.size === 0) return first;
  const reread = items
    .filter((i) => suspect.has(i.id))
    .map((i) => ({ id: i.id, request: columnRequest(pick, withheldBrief(i.brief)) }));
  const second = (await judgeStage(s1, "column", reread)).filter((j) => j.job !== "injection");
  const kept = first.filter((j) => j.job === "injection" || !suspect.has(splitSubject(j.subject).column));
  return [...kept, ...second];
}

/** The outcome follow-up, after `is_outcome` acts as yes and the two-value fit test passes. */
export function judgeOutcome(
  s1: System1,
  column: string,
  header: string,
  values: readonly [string, string],
): Promise<S1Judgement[]> {
  return judgeStage(s1, "outcome", [{ id: column, request: outcomeRequest(header, values) }]);
}

export interface ApplicabilityInput extends ColumnInput {
  /** The finding id: the subject of the judgement. */
  finding: string;
  check: PreconditionCheck;
  title: string;
}

/** Audit stage 5: one request per flagged check that declares a precondition (§5.9.9). */
export function judgeApplicability(
  s1: System1,
  flagged: readonly ApplicabilityInput[],
): Promise<S1Judgement[]> {
  const items = flagged.flatMap((f): S1Item[] => {
    const brief = columnBrief(f.profile, f.values);
    return brief ? [{ id: f.finding, request: applicabilityRequest(f.check, f.title, brief) }] : [];
  });
  return judgeStage(s1, "applicability", items);
}

/** Audit stage 6: one request per AI sentence, with placeholders filled and ≤ 20 lines of computed facts. */
export function checkClaims(
  s1: System1,
  sentences: readonly { id: string; sentence: string; facts: readonly string[] }[],
): Promise<S1Judgement[]> {
  return judgeStage(
    s1,
    "claim",
    sentences.map((s) => ({ id: s.id, request: claimRequest(s.sentence, s.facts) })),
  );
}

/** Ask step 4: the router, after code's screen and people check. Subject: "question". */
export function routeQuestion(
  s1: System1,
  question: string,
  fields: { columns: readonly string[]; metrics: readonly string[]; checks?: readonly string[] },
): Promise<S1Judgement[]> {
  return judgeStage(s1, "route", [
    { id: "question", request: routeRequest(question, fields.columns, fields.metrics, fields.checks) },
  ]);
}
