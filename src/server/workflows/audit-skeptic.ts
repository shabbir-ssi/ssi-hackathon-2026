import "server-only";
import { BudgetError } from "@/lib/errors";
import { ask } from "../agents/agent";
import { skeptic, type SkepticInput, type Verdicts } from "../agents/skeptic";
import type { AuditDeps } from "./audit-prepare";

/**
 * The Skeptic's confirm votes (spec §5.2, AC-30). One Haiku verdict stands for every finding, except where it
 * would reject or lower a High or Critical finding: then two more Haiku votes are asked on the same findings in a
 * different order, and the verdict stands only if all three agree. Otherwise Sonnet, at high effort, decides that
 * finding. A vote that fails counts as a disagreement; a tie-break that fails keeps the finding as code found it.
 */
export type Verdict = Verdicts["verdicts"][number];

const SERIOUS = new Set(["critical", "high"]);

/** The same findings in another order: votes vary by order, because sampling settings do not reach the model (§9 #27). */
export function reordered(input: SkepticInput, vote: number): SkepticInput {
  const findings = [...input.findings];
  const shift = Math.floor(findings.length / 2);
  const order = vote === 1 ? findings.reverse() : [...findings.slice(shift), ...findings.slice(0, shift)];
  return { ...input, findings: order };
}

async function verdicts(deps: AuditDeps, input: SkepticInput, tier?: "strong"): Promise<Verdict[] | null> {
  try {
    return (await ask(deps.call, skeptic, input, tier)).output.verdicts;
  } catch (error) {
    if (error instanceof BudgetError) throw error;
    return null;
  }
}

const agrees = (votes: Verdict[] | null, v: Verdict) =>
  votes?.some((o) => o.id === v.id && o.verdict === v.verdict) ?? false;

/** The verdicts that need confirming: a rejection or a lowering of a High or Critical finding. */
export function contested(input: SkepticInput, first: readonly Verdict[]): Verdict[] {
  const serious = new Set(input.findings.filter((f) => SERIOUS.has(f.severity)).map((f) => f.id));
  return first.filter((v) => v.verdict !== "keep" && serious.has(v.id));
}

async function tieBreak(
  deps: AuditDeps,
  input: SkepticInput,
  ids: Set<string>,
): Promise<Map<string, Verdict>> {
  const findings = input.findings.filter((f) => ids.has(f.id));
  const decided = (await verdicts(deps, { ...input, findings }, "strong")) ?? [];
  return new Map(
    decided.filter((v) => ids.has(v.id)).map((v) => [v.id, { ...v, reason: `Sonnet decided: ${v.reason}` }]),
  );
}

/** One Haiku verdict per finding, confirmed by votes and a Sonnet tie-break where a serious finding is at stake. */
export async function confirmedVerdicts(deps: AuditDeps, input: SkepticInput): Promise<Verdict[]> {
  const first = await verdicts(deps, input);
  if (!first) return [];
  const challenged = contested(input, first);
  if (challenged.length === 0) return first;
  const votes = await Promise.all([verdicts(deps, reordered(input, 1)), verdicts(deps, reordered(input, 2))]);
  const undecided = new Set(challenged.filter((v) => !votes.every((vs) => agrees(vs, v))).map((v) => v.id));
  if (undecided.size === 0) return first;
  const decided = await tieBreak(deps, input, undecided);
  // An undecided finding Sonnet gave no verdict for stays as code found it.
  return first.flatMap((v) =>
    undecided.has(v.id) ? (decided.has(v.id) ? [decided.get(v.id) as Verdict] : []) : [v],
  );
}
