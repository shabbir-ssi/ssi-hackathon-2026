import type { Dataset } from "../dataset/types";
import { TREND_ROW_LIMIT, TREND_TOOLS } from "../tools/candidates";
import { isToolName } from "../tools/registry";
import type { ToolName } from "../tools/types";
import { hitCount, kindOf, ruleKind, WHERE_SHOWN, type Finding, type Mark } from "./findings";
import type { AiText, Settled } from "./notes";
import { severityOf } from "./severity";
import { verify, type ToolCall } from "./verifier";

/**
 * What the AI analyst says looks wrong (spec §10.2, AC-40). Every statement becomes a result and none is
 * hidden. Code runs the catalogue call the AI attached, when it can: hits give the tick ("verified", from
 * AI); a valid call with no hits is "no_support", shown with the call code ran; no call, an unknown tool or
 * column, or invalid arguments is "not_checkable" with the reason. Only ticked results get a severity.
 */
export interface AiStatement {
  statement: string;
  call: { tool: string; args: Record<string, unknown> } | null;
}

export interface AiCheck {
  dataset: Dataset;
  rows: number;
  /** Who said it, e.g. "AI analyst". */
  by: string;
}

type Unticked = Exclude<Mark, "verified">;

/** Every string anywhere inside a call's arguments: where column names appear. */
export function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

/** A masked or special-category column named in the arguments: such a call is never run for a model. */
function guardedColumn(dataset: Dataset, args: unknown): string | undefined {
  const guarded = new Set(
    dataset.tables.flatMap((t) => t.columns.filter((c) => c.masked || c.specialCategory).map((c) => c.id)),
  );
  return strings(args).find((s) => guarded.has(s));
}

const titleOf = (tool?: string) => (tool ? `AI finding: ${tool.replaceAll("_", " ")}` : "AI finding");

function unticked(id: string, s: AiStatement, by: string, why: { mark: Unticked; reason: string }): Finding {
  const tool = s.call && isToolName(s.call.tool) ? s.call.tool : undefined;
  return {
    id,
    callId: id,
    tool: tool ?? "none",
    title: titleOf(tool),
    claim: s.statement,
    kind: tool ? kindOf(tool) : "error",
    status: "rejected",
    reason: why.reason,
    proposedBy: by,
    hits: 0,
    where: [],
    origin: "ai",
    mark: why.mark,
  };
}

/** Why the call cannot be run at all, or null when it can. */
function refusal({ dataset, rows }: AiCheck, s: AiStatement): string | null {
  if (!s.call) return "no catalogue check can test this";
  if (!isToolName(s.call.tool)) return `unknown tool ${s.call.tool}`;
  // The same cap code keeps for itself: a trend test compares every pair of rows.
  if (TREND_TOOLS.includes(s.call.tool) && rows > TREND_ROW_LIMIT)
    return `trend tests are limited to ${TREND_ROW_LIMIT} rows`;
  const guarded = guardedColumn(dataset, s.call.args);
  return guarded ? `the call names a masked or special-category column (${guarded})` : null;
}

export async function checkAiFinding(id: string, s: AiStatement, input: AiCheck): Promise<Finding> {
  const refused = refusal(input, s);
  const cannot = (reason: string) => unticked(id, s, input.by, { mark: "not_checkable", reason });
  if (refused || !s.call) return cannot(refused ?? "no call");
  const call: ToolCall = {
    id,
    tool: s.call.tool as ToolName,
    title: titleOf(s.call.tool),
    args: s.call.args,
  };
  const checkedBy = { tool: call.tool, args: call.args };
  const check = await verify(input.dataset, call);
  if (check.status === "rejected") {
    if (!check.output) return cannot(check.reason);
    if (!check.output.applicable) return { ...cannot(check.reason), checkedBy };
    const reason = `code ran ${call.tool} and found no support`;
    return { ...unticked(id, s, input.by, { mark: "no_support", reason }), checkedBy };
  }
  return {
    id,
    callId: id,
    tool: call.tool,
    title: call.title,
    claim: s.statement,
    kind: kindOf(call.tool),
    severity: severityOf({
      tool: call.tool,
      output: check.output,
      rows: input.rows,
      ruleKind: ruleKind(call),
    }),
    status: "proven",
    proposedBy: input.by,
    hits: hitCount(check.output),
    where: check.output.hits.slice(0, WHERE_SHOWN).map((h) => h.where),
    resultHash: check.resultHash,
    measures: check.output.measures,
    origin: "ai",
    mark: "verified",
    checkedBy,
  };
}

/** The statement as a text to ground: `{{hits}}` is the count code measured, or "some" when it measured none. */
export function claimText(finding: Finding): AiText {
  return {
    id: finding.id,
    text: finding.claim,
    values: { hits: finding.mark === "verified" ? finding.hits : "some" },
  };
}

/** Applies the grounding result: a statement that kept an untraced number is withheld and loses its tick. */
export function withSettledClaim(finding: Finding, settled: Settled): Finding {
  if (!settled.withheld) return { ...finding, claim: settled.text };
  const { severity: _severity, ...rest } = finding;
  return { ...rest, claim: settled.text, status: "rejected", mark: "withheld", reason: settled.text };
}
