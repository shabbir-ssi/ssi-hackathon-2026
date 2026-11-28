import "server-only";
import { buildAnalysis, type Analysis } from "@/engine/profile/analysis";
import type { ColumnProfile } from "@/engine/profile/column";
import { strings } from "@/engine/verify/ai-findings";
import type { Finding } from "@/engine/verify/findings";
import { attachInterpretations, meaningText, type Interpretation } from "@/engine/verify/interpret";
import { settleTexts } from "@/engine/verify/notes";
import { lowerOnly, type Severity } from "@/engine/verify/severity";
import type { ConfirmedRoles } from "@/packs/role-readings";
import { ask } from "../agents/agent";
import type { SkepticInput, Verdicts } from "../agents/skeptic";
import { specialist, SPECIALISTS, type FindingBrief, type Specialist } from "../agents/specialist";
import { columnLabels, restateWith } from "./audit-ai";
import type { CheckRun } from "./audit-checks";
import type { AuditDeps, Prepared } from "./audit-prepare";
import type { Applicability } from "./audit-claims";
import { confirmedVerdicts } from "./audit-skeptic";

/**
 * Stage 5 (spec §10.8): the specialists interpret the ticked findings, the Skeptic challenges what code
 * found on its own, and code builds the analysis block. The three run together and none changes a claim.
 */
const RANK: (Severity | undefined)[] = ["critical", "security", "high", "medium", "low", "observation"];
const WHERE_TO_MODEL = 5;
const MEASURES_TO_MODEL = 24;
/** The most severe per call: enough to judge, small enough to answer within the token limit. */
const PER_SPECIALIST = 20;
const TO_SKEPTIC = 25;

const bySeverity = (a: Finding, b: Finding) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity);
const ticked = (f: Finding) => f.status === "proven" && f.mark === "verified";

function areaOf(f: Finding, packIds: ReadonlySet<string>): Specialist {
  if (packIds.has(f.callId)) return "domain";
  return f.kind === "pattern" ? "statistics" : "integrity";
}

function briefOf(f: Finding): FindingBrief {
  return {
    id: f.id,
    tool: f.tool,
    title: f.title,
    claim: f.claim,
    hits: f.hits,
    where: f.where.slice(0, WHERE_TO_MODEL),
    measures: Object.fromEntries(Object.entries(f.measures ?? {}).slice(0, MEASURES_TO_MODEL)),
  };
}

export interface Interpreted {
  /** The areas that had ticked findings, in the fixed order. */
  specialists: Specialist[];
  apply: (findings: readonly Finding[]) => Finding[];
}

/** One call per area with ticked findings; each meaning is grounded, and one that fails is withheld. */
export async function interpret(
  deps: AuditDeps,
  ctx: Prepared,
  findings: readonly Finding[],
  packIds: ReadonlySet<string>,
): Promise<Interpreted> {
  const mine = (focus: Specialist) =>
    findings
      .filter((f) => ticked(f) && areaOf(f, packIds) === focus)
      .sort(bySeverity)
      .slice(0, PER_SPECIALIST);
  const specialists = SPECIALISTS.filter((focus) => mine(focus).length > 0);
  const replies = await Promise.all(
    specialists.map(async (focus) => {
      const asked = mine(focus);
      const { output } = await ask(deps.call, specialist, { focus, findings: asked.map(briefOf) });
      const ids = new Set(asked.map((f) => f.id));
      return output.interpretations.filter((i) => ids.has(i.id));
    }),
  );
  const interpretations: Interpretation[] = replies.flat();
  const byId = new Map(findings.map((f) => [f.id, f]));
  const texts = interpretations.flatMap((i) => {
    const finding = byId.get(i.id);
    return finding ? [meaningText(finding, i)] : [];
  });
  const labels = [...columnLabels(ctx), ...findings.flatMap((f) => [f.title, f.claim])];
  const meanings = await settleTexts(texts, labels, restateWith(deps, "specialist"));
  const columns = new Set(ctx.table.columns.map((c) => c.id));
  return { specialists, apply: (all) => attachInterpretations(all, { interpretations, meanings, columns }) };
}

function profileLine(p: ColumnProfile): SkepticInput["columns"][number] {
  const range = p.numeric ?? p.dates;
  return {
    column: p.column,
    type: p.semantic ? `${p.physical}/${p.semantic}` : p.physical,
    distinct: p.distinct,
    filled: Math.round(p.completeness * 1000) / 1000,
    ...(range && !p.masked ? { range: `${range.min}…${range.max}` } : {}),
  };
}

/** Profile lines of the columns the findings' calls name (special-category columns never). */
function namedColumns(
  ctx: Prepared,
  findings: readonly Finding[],
  checks: CheckRun,
): SkepticInput["columns"] {
  const calls = new Map(checks.calls.map((c) => [c.id, c]));
  const named = new Set(findings.flatMap((f) => strings(calls.get(f.callId)?.args)));
  const profiles = ctx.sheet.tables.find((t) => t.table === ctx.table.id)?.columns ?? [];
  return profiles.filter((p) => named.has(p.column) && !p.special).map(profileLine);
}

export type Challenge = (findings: readonly Finding[]) => Finding[];

function applyVerdicts(verdicts: Verdicts["verdicts"]): Challenge {
  const byId = new Map(verdicts.map((v) => [v.id, v]));
  return (findings) =>
    findings.map((f) => {
      const v = byId.get(f.id);
      if (!v || f.origin !== "code" || f.status !== "proven" || v.verdict === "keep") return f;
      if (v.verdict === "reject") return { ...f, status: "rejected", reason: `skeptic: ${v.reason}` };
      const severity = f.severity ? lowerOnly(f.severity, v.severity) : undefined;
      return { ...f, ...(severity ? { severity } : {}), reason: `skeptic lowered it: ${v.reason}` };
    });
}

/** The Skeptic judges only what code found on its own: keep, lower or reject. It never sees an AI result. */
export async function challenge(
  deps: AuditDeps,
  ctx: Prepared,
  found: { coded: readonly Finding[]; checks: CheckRun; labels: ReadonlyMap<string, Applicability> },
): Promise<Challenge> {
  const { coded, checks, labels } = found;
  const proven = coded.filter(ticked).sort(bySeverity).slice(0, TO_SKEPTIC);
  if (proven.length === 0) return (findings) => [...findings];
  const label = (id: string) => (labels.has(id) ? { applicability: labels.get(id) } : {});
  const input: SkepticInput = {
    card: ctx.card,
    findings: proven.map((f) => ({ ...briefOf(f), severity: f.severity ?? "observation", ...label(f.id) })),
    columns: namedColumns(ctx, proven, checks),
  };
  return applyVerdicts(await confirmedVerdicts(deps, input));
}

/** The analysis block, built by code; the outcome breakdowns appear once an outcome role is ticked. */
export async function analyse(deps: AuditDeps, ctx: Prepared, roles: ConfirmedRoles): Promise<Analysis> {
  const analysis = buildAnalysis(ctx.table, {
    ...(roles.outcome ? { outcome: roles.outcome } : {}),
    ...(roles.positive === undefined ? {} : { positive: roles.positive }),
  });
  await deps.emit("analysis.built", "tools", {
    columns: analysis.columns.length,
    relationships: analysis.relationships.length,
    breakdowns: analysis.outcome?.breakdowns.length ?? 0,
  });
  return analysis;
}
