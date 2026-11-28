import "server-only";
import type { Finding } from "@/engine/verify/findings";
import { checkClaims, judgeApplicability, type ApplicabilityInput } from "../system1/jobs";
import { MAX_FACTS, type PreconditionCheck } from "../system1/questions";
import type { S1Judgement } from "../system1/types";
import type { CheckRun } from "./audit-checks";
import type { Prepared } from "./audit-prepare";
import type { StagedDeps } from "./audit-system1";

/**
 * System 1 in stages 5 and 6 (spec §5.10.3, §5.9.9). Applicability: each flagged check that declares a
 * precondition gets one typed question; from 0.70 the result is labelled "applies", up to 0.30 "likely not
 * applicable", and the Skeptic receives the label. The check has already run and is shown either way. Claim
 * check: each Reporter sentence, numbers filled, is asked whether it follows from code's facts.
 */
export type Applicability = NonNullable<Finding["applicability"]>;

interface CallArgs {
  column?: unknown;
  rule?: { kind?: unknown; column?: unknown };
}

/** Which §5.9.9 precondition a call declares, and the column it is about; null for every other call. */
export function precondition(
  tool: string,
  args: unknown,
): { check: PreconditionCheck; column: string } | null {
  const a = (args ?? {}) as CallArgs;
  const column = typeof a.column === "string" ? a.column : a.rule?.column;
  const rule = tool === "cross_field_rule" ? `${tool}:${String(a.rule?.kind)}` : tool;
  const check = PRECONDITION_OF[rule];
  return check && typeof column === "string" ? { check, column } : null;
}

/** The catalogue calls that declare each precondition (the pack's outlier screen uses `modified_z`). */
const PRECONDITION_OF: Record<string, PreconditionCheck> = {
  benford: "benford",
  id_gaps: "id_gaps",
  outliers: "outliers",
  modified_z: "outliers",
  "cross_field_rule:round": "round",
};

function inputsOf(ctx: Prepared, coded: readonly Finding[], checks: CheckRun): ApplicabilityInput[] {
  const calls = new Map(checks.calls.map((c) => [c.id, c]));
  const profiles = ctx.sheet.tables.find((t) => t.table === ctx.table.id)?.columns ?? [];
  return coded.flatMap((f): ApplicabilityInput[] => {
    const call = calls.get(f.callId);
    const pre = call && f.status === "proven" ? precondition(call.tool, call.args) : null;
    const index = pre ? profiles.findIndex((p) => p.column === pre.column) : -1;
    const profile = profiles[index];
    if (!pre || !profile) return [];
    return [
      {
        id: pre.column,
        profile,
        values: ctx.table.values[index] ?? [],
        finding: f.id,
        check: pre.check,
        title: f.title,
      },
    ];
  });
}

export interface Labelled {
  labels: Map<string, Applicability>;
  judgements: S1Judgement[];
}

/** Stage 5: one typed question per flagged precondition check; the review band gives no label. */
export async function labelApplicability(
  deps: StagedDeps,
  ctx: Prepared,
  found: { coded: readonly Finding[]; checks: CheckRun },
): Promise<Labelled> {
  const inputs = inputsOf(ctx, found.coded, found.checks);
  if (inputs.length === 0) return { labels: new Map(), judgements: [] };
  const judgements = await judgeApplicability(deps.s1, inputs);
  const labels = new Map<string, Applicability>();
  for (const j of judgements) {
    if (j.band !== "act") continue;
    labels.set(j.subject, j.answer === true ? "applies" : "likely_not_applicable");
  }
  return { labels, judgements };
}

export const withLabels = (
  findings: readonly Finding[],
  labels: ReadonlyMap<string, Applicability>,
): Finding[] =>
  findings.map((f) => {
    const label = labels.get(f.id);
    return label ? { ...f, applicability: label } : f;
  });

/** Sentences of the filled report, in order. */
export function sentencesOf(parts: readonly (string | undefined)[]): string[] {
  return parts
    .flatMap((p) => (p ?? "").split(/(?<=[.!?])\s+/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const SEVERITY_ORDER = ["critical", "security", "high", "medium", "low", "observation"] as const;

/** "3 critical, 2 medium and 1 observation": the verified findings per severity, most severe first. */
export function severityWords(verified: readonly Finding[]): string {
  const parts = SEVERITY_ORDER.flatMap((s) => {
    const n = verified.filter((f) => (f.severity ?? "observation") === s).length;
    const word = s === "observation" && n !== 1 ? "observations" : s;
    return n > 0 ? [`${n} ${word}`] : [];
  });
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

/**
 * At most 20 lines of code-computed facts (spec §5.10.3), worded the way the Reporter is asked to write: the
 * coverage counts, the verified findings per severity with the AI's confirmed share, the key analysis lines and
 * pack metrics (`keyLines`, whole sentences), every verified finding's claim, most severe first, then the AI
 * results code could not confirm. A report sentence is then judged against the same facts it was written from.
 */
export function claimFacts(
  findings: readonly Finding[],
  coverage: { passed: number; flagged: number; notRun: unknown[] },
  keyLines: readonly string[] = [],
): string[] {
  const planned = coverage.passed + coverage.flagged + coverage.notRun.length;
  const head = `Code planned ${planned} checks: ${coverage.passed} ran and found nothing, ${coverage.flagged} flagged something and ${coverage.notRun.length} could not run.`;
  const rank = (f: Finding) => SEVERITY_ORDER.indexOf(f.severity ?? "observation");
  const verified = findings
    .filter((f) => f.status === "proven" && f.mark === "verified")
    .sort((a, b) => rank(a) - rank(b));
  const fromAi = verified.filter((f) => f.origin === "ai").length;
  const unconfirmed = findings.filter((f) => f.origin === "ai" && f.mark !== "verified");
  const bySeverity = severityWords(verified);
  return [
    head,
    `Code verified ${verified.length} findings${bySeverity ? ` (${bySeverity})` : ""}; ${fromAi} of them were stated by the AI and confirmed by code. ${unconfirmed.length} AI results could not be confirmed by code.`,
    ...keyLines,
    ...verified.map((f) => `Verified, ${f.severity ?? "observation"}: ${f.claim}`),
    ...unconfirmed.map((f) => `AI reading that code could not confirm: ${f.claim}`),
  ].slice(0, MAX_FACTS);
}

export interface ClaimCheck {
  flagged: string[];
  judgements: S1Judgement[];
}

/** Stage 6: a sentence is flagged when `supported` ≤ 0.30, or it claims a cause or judges a person (≥ 0.70). */
export async function claimCheck(
  deps: StagedDeps,
  sentences: readonly string[],
  facts: readonly string[],
): Promise<ClaimCheck> {
  if (sentences.length === 0) return { flagged: [], judgements: [] };
  const judgements = await checkClaims(
    deps.s1,
    sentences.map((sentence, i) => ({ id: `sentence-${i + 1}`, sentence, facts })),
  );
  const flagged = judgements
    .filter((j) => j.band === "act" && j.answer === false)
    .map((j) => sentences[Number(j.subject.slice("sentence-".length)) - 1] ?? "")
    .filter(Boolean);
  return { flagged, judgements };
}
