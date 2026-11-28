import type { Dataset } from "../dataset/types";
import type { ToolName, ToolOutput } from "../tools/types";
import { claimFor } from "./messages";
import { SEVERITIES, severityOf, type Severity } from "./severity";
import { isMeasureOnly, verify, type ToolCall } from "./verifier";

/**
 * Findings (spec §5.3, §10.2). Code runs every check; each call with hits becomes a finding whose claim code
 * writes from the tool's fixed message, re-run by the verifier and given a severity by the rubric. Results
 * the AI analyst states are findings too (`origin: "ai"`, built in ai-findings.ts): always kept, and marked
 * by what code made of them.
 */
export const FIX_TYPES = [
  "drop_column",
  "merge_values",
  "exclude_from_model",
  "review_rows",
  "recode_missing",
] as const;
export type FixType = (typeof FIX_TYPES)[number];

export interface Fix {
  type: FixType;
  columns: string[];
  detail?: string;
}

/** How a result is shown (§10.2): only `verified` carries the green tick. */
export const MARKS = ["verified", "not_checkable", "no_support", "withheld"] as const;
export type Mark = (typeof MARKS)[number];

export type FindingKind = "error" | "pattern" | "security";

export interface Finding {
  id: string;
  callId: string;
  /** The catalogue tool behind the result; "none" for an AI result that names no usable tool. */
  tool: ToolName | "none";
  title: string;
  claim: string;
  kind: FindingKind;
  /** Set by code, and only for results that carry the tick (absent on unticked AI results). */
  severity?: Severity;
  status: "proven" | "rejected";
  reason?: string;
  proposedBy: string;
  hits: number;
  where: string[];
  resultHash?: string;
  measures?: ToolOutput["measures"];
  /** Amendment A1 (§10.8), all optional so results stored before it still load. */
  origin?: "code" | "ai";
  mark?: Mark;
  /** The call code ran for an AI finding. */
  checkedBy?: { tool: ToolName; args: unknown };
  /** AI interpretation, placeholders filled by code. */
  meaning?: string;
  fix?: Fix;
  relatedTo?: string[];
  /** System 1's label on a flagged check that declares a precondition (§5.9.9); absent in the review band. */
  applicability?: "applies" | "likely_not_applicable";
}

export const WHERE_SHOWN = 20;
export const hitCount = (output?: ToolOutput) => Number(output?.measures.hits ?? output?.hits.length ?? 0);
export const ruleKind = (call: ToolCall) => (call.args.rule as { kind?: string } | undefined)?.kind;

const PROBE: ToolOutput = { applicable: true, hits: [], measures: {} };

/** Statistical tools give patterns, the injection scan a security result, everything else an error. */
export function kindOf(tool: ToolName): FindingKind {
  if (tool === "injection_scan") return "security";
  return severityOf({ tool, output: PROBE, rows: 1 }) === "observation" ? "pattern" : "error";
}

/** `spearman_bh` feeds `noise_column`, `collinear_pair` and the analysis block (§10.5); it is not a finding. */
export const ANALYSIS_ONLY: readonly ToolName[] = ["spearman_bh"];

export interface CodeInput {
  dataset: Dataset;
  calls: readonly ToolCall[];
  outputs: ReadonlyMap<string, ToolOutput>;
  rows: number;
  /** Pack calls: a measure-only screen among them (the pay gap) is a finding without hits. */
  screens?: ReadonlySet<string>;
}

function flagged(call: ToolCall, { outputs, screens }: CodeInput): boolean {
  const out = outputs.get(call.id);
  if (!out?.applicable || ANALYSIS_ONLY.includes(call.tool)) return false;
  return hitCount(out) > 0 || (isMeasureOnly(call.tool) && (screens?.has(call.id) ?? false));
}

async function codeFinding(id: string, call: ToolCall, input: CodeInput): Promise<Finding> {
  const check = await verify(input.dataset, call);
  const base = {
    id,
    callId: call.id,
    tool: call.tool,
    title: call.title,
    kind: kindOf(call.tool),
    proposedBy: "code",
    origin: "code" as const,
  };
  if (check.status === "rejected") {
    const claim = claimFor(call, input.outputs.get(call.id) ?? PROBE);
    return { ...base, claim, severity: "low", status: "rejected", reason: check.reason, hits: 0, where: [] };
  }
  return {
    ...base,
    claim: claimFor(call, check.output),
    severity: severityOf({
      tool: call.tool,
      output: check.output,
      rows: input.rows,
      ruleKind: ruleKind(call),
    }),
    status: "proven",
    mark: "verified",
    hits: hitCount(check.output),
    where: check.output.hits.slice(0, WHERE_SHOWN).map((h) => h.where),
    resultHash: check.resultHash,
    measures: check.output.measures,
  };
}

/** One finding per call that flagged something, in call order, each re-run by the verifier (AC-9, AC-42). */
export function codeFindings(input: CodeInput): Promise<Finding[]> {
  const found = input.calls.filter((call) => flagged(call, input));
  return Promise.all(found.map((call, i) => codeFinding(`f${i + 1}`, call, input)));
}

/** Severity totals cover ticked results only (AC-41): unticked AI results carry no severity. */
export function severityTotals(findings: readonly Finding[]): Record<Severity, number> {
  const totals = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of findings) if (f.status === "proven" && f.severity) totals[f.severity] += 1;
  return totals;
}
