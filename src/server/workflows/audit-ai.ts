import "server-only";
import { insightTexts, questionTexts, settledInsights, settledQuestions } from "@/engine/facts/items";
import type { AiInsights, Fact } from "@/engine/facts/types";
import { maskedSamples } from "@/engine/profile/card";
import type { ColumnProfile } from "@/engine/profile/column";
import { toolMenu } from "@/engine/tools/menu";
import { checkAiFinding, claimText, withSettledClaim } from "@/engine/verify/ai-findings";
import type { Finding } from "@/engine/verify/findings";
import { settledText, settleTexts, type AiText, type Note, type Restate } from "@/engine/verify/notes";
import { BudgetError } from "@/lib/errors";
import { PACKS, type PackRun } from "@/packs";
import type { RoleReading } from "@/packs/role-readings";
import { ask } from "../agents/agent";
import { aiAnalyst, type AnalystReading, type ColumnBrief, type System1Brief } from "../agents/ai-analyst";
import { restater } from "../agents/restater";
import { factBookFor, packBriefs } from "./audit-insights";
import type { AuditDeps, Prepared } from "./audit-prepare";
import type { DomainVerdict } from "./domain";

/**
 * The AI analyst's side of the audit (spec §5.2, §5.3): one call in stage 3, then in stage 4 code checks
 * each finding it stated and grounds every sentence it wrote. Nothing it said is dropped: each result is
 * kept with the mark code gave it.
 */
export const ANALYST = "AI analyst";
const MAX_COLUMNS = 150;
const SAMPLES = 3;

function brief(
  profile: ColumnProfile,
  values: Prepared["table"]["values"][number],
  withheld: ReadonlySet<string>,
): ColumnBrief {
  const range = profile.numeric ?? profile.dates;
  return {
    column: profile.column,
    header: profile.header,
    type: profile.semantic ? `${profile.physical}/${profile.semantic}` : profile.physical,
    distinct: profile.distinct,
    filled: Math.round(profile.completeness * 1000) / 1000,
    ...(range ? { min: range.min, max: range.max } : {}),
    masked: profile.masked,
    // Possible instruction-like text (System 1 from 0.30): no samples in any later prompt (AC-32).
    samples: withheld.has(profile.column) ? [] : maskedSamples(values, profile, SAMPLES),
  };
}

/** The column profile and masked samples of the audited table; special-category columns are left out. */
export function columnBriefs(ctx: Prepared): ColumnBrief[] {
  const profiles = ctx.sheet.tables.find((t) => t.table === ctx.table.id)?.columns ?? [];
  return profiles
    .flatMap((p, i) => (p.special ? [] : [brief(p, ctx.table.values[i] ?? [], ctx.system1.withheld)]))
    .slice(0, MAX_COLUMNS);
}

/** System 1's reading as the analyst sees it: the first pick with its band, then each column's readings. */
export function system1Brief(ctx: Prepared): System1Brief {
  const domain = ctx.system1.judgements.find((j) => j.job === "domain");
  return {
    firstPick: {
      pack: ctx.system1.first.pack,
      band: domain?.band ?? "hand_off",
      by: domain?.source ?? "claude",
    },
    columns: ctx.system1.readings,
  };
}

/** The fixed note a result carries when the analyst's call failed: the audit goes on without its reading. */
export const ANALYST_UNAVAILABLE =
  "The AI's reading of this file was unavailable for this run. Every code check still ran.";

export interface Asked {
  reading: AnalystReading;
  /** True when the call failed after its retries and `reading` is the empty stand-in. */
  unavailable: boolean;
  /** The facts code computed for the analyst to cite; its items are grounded against them in stage 4. */
  facts: Fact[];
}

/** The stand-in reading when the call failed: the fallback domain and nothing else. */
const emptyReading = (domain: AnalystReading["domain"]): AnalystReading => ({
  domain,
  packRoles: [],
  roles: [],
  analysis: [],
  insights: [],
  trends: [],
  questions: [],
  findings: [],
  notes: [],
});

/**
 * Stage 3: the one analyst call, started beside the code checks and the cube design. Its reading adds to the
 * audit and gates nothing: when the call fails after its retries the audit continues on `fallback` (the first
 * pick's domain) with no AI roles, findings, notes, analysis or questions. Only the spending cap still stops
 * the run. `start` is the first pick's pack run: its metrics go into the fact book.
 */
export async function askAnalyst(
  deps: AuditDeps,
  ctx: Prepared,
  fallback: AnalystReading["domain"],
  start: PackRun,
): Promise<Asked> {
  const facts = factBookFor(ctx, start);
  const input = {
    card: ctx.card,
    system1: system1Brief(ctx),
    table: ctx.table.id,
    columns: columnBriefs(ctx),
    tools: toolMenu(),
    packs: packBriefs(PACKS.values()),
    facts,
  };
  try {
    return { reading: (await ask(deps.call, aiAnalyst, input)).output, unavailable: false, facts };
  } catch (error) {
    if (error instanceof BudgetError) throw error;
    const reason = error instanceof Error ? error.message.slice(0, 200) : "no usable reply";
    await deps.emit("guardrail.triggered", "ai_analyst", { guard: "analyst_unavailable", reason });
    return { reading: emptyReading(fallback), unavailable: true, facts };
  }
}

/** The one "restate it without the number" retry of AC-41. A failed retry leaves the texts withheld. */
export function restateWith(deps: AuditDeps, role: "ai_analyst" | "specialist"): Restate {
  return async (failed) => {
    const reply = await ask(deps.call, restater(role), { texts: failed }).catch((error: unknown) => {
      if (error instanceof BudgetError) throw error;
      return null;
    });
    return new Map((reply?.output.texts ?? []).map((t) => [t.id, t.text]));
  };
}

/** Column names may hold digits ("q4_sales"): a number inside one is a label, not a computed value. */
export const columnLabels = (ctx: Prepared) =>
  ctx.dataset.tables.flatMap((t) => t.columns.flatMap((c) => [c.header, c.id]));

export interface AiReading {
  verdict: DomainVerdict;
  roles: RoleReading[];
  findings: Finding[];
  notes: Note[];
  insights: AiInsights;
  /** The analyst's suggested questions that passed grounding: the only ones the Ask tab offers. */
  questions: string[];
}

export interface ReadingInput {
  reading: AnalystReading;
  /** The verdict and role readings with the AI's reasons still raw: they are grounded here. */
  verdict: DomainVerdict;
  roles: RoleReading[];
  /** The analyst's call failed: the result says so in one fixed note. */
  unavailable?: boolean;
  /** The fact book the analyst's analysis, insights and trends cite. */
  facts?: Fact[];
}

const unavailableNotes = (input: ReadingInput): Note[] =>
  input.unavailable ? [{ text: ANALYST_UNAVAILABLE, by: "code", mark: "not_checkable" }] : [];

function textsOf(input: ReadingInput, checked: readonly Finding[]): AiText[] {
  const reasons = input.verdict.source === "ai" ? input.verdict.reasons : [];
  return [
    ...reasons.map((text, i) => ({ id: `d${i}`, text })),
    ...input.roles.map((r, i) => ({ id: `r${i}`, text: r.reason })),
    ...checked.map(claimText),
    ...input.reading.notes.map((n, i) => ({ id: `n${i}`, text: n.text })),
    ...insightTexts(input.reading, input.facts ?? []),
    ...questionTexts(input.reading.questions),
  ];
}

async function emitReading(deps: AuditDeps, out: AiReading): Promise<void> {
  await deps.emit("domain.verified", "ai_analyst", { ...out.verdict });
  await deps.emit("roles.read", "ai_analyst", {
    roles: out.roles.map((r) => ({ role: r.role, column: r.column, verified: r.verified, why: r.why })),
  });
  for (const f of out.findings) {
    await deps.emit("ai.finding.stated", "ai_analyst", { id: f.id, tool: f.tool, title: f.title });
    await deps.emit("ai.finding.checked", "verifier", {
      id: f.id,
      mark: f.mark,
      tool: f.tool,
      title: f.title,
      hits: f.hits,
      reason: f.reason ?? null,
    });
  }
  for (const n of out.notes)
    await deps.emit("note.recorded", n.by === ANALYST ? "ai_analyst" : "workflow", {
      about: n.about ?? null,
      mark: n.mark,
    });
}

/** Stage 4: checks the AI's findings, grounds everything it wrote, and records it. */
export async function settleReading(deps: AuditDeps, ctx: Prepared, input: ReadingInput): Promise<AiReading> {
  const check = { dataset: ctx.dataset, rows: ctx.table.rows, by: ANALYST };
  const checked = await Promise.all(
    input.reading.findings.map((s, i) => checkAiFinding(`a${i + 1}`, s, check)),
  );
  const texts = textsOf(input, checked);
  const settled = await settleTexts(texts, columnLabels(ctx), restateWith(deps, "ai_analyst"));
  const known = new Set(ctx.table.columns.map((c) => c.id));
  const out: AiReading = {
    verdict:
      input.verdict.source === "ai"
        ? {
            ...input.verdict,
            reasons: input.verdict.reasons.map((_, i) => settledText(settled, `d${i}`).text),
          }
        : input.verdict,
    roles: input.roles.map((r, i) => ({ ...r, reason: settledText(settled, `r${i}`).text })),
    findings: checked.map((f) => withSettledClaim(f, settledText(settled, f.id))),
    notes: [
      ...input.reading.notes.map((n, i) => {
        const text = settledText(settled, `n${i}`);
        return {
          text: text.text,
          by: ANALYST,
          ...(n.about && known.has(n.about) ? { about: n.about } : {}),
          mark: text.withheld ? ("withheld" as const) : ("not_checkable" as const),
        };
      }),
      ...unavailableNotes(input),
    ],
    insights: settledInsights(input.reading, input.facts ?? [], settled),
    questions: settledQuestions(input.reading.questions, settled),
  };
  await emitReading(deps, out);
  return out;
}
