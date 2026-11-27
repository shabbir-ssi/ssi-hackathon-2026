import type { Dataset } from "../dataset/types";
import { ground } from "../grounding/grounding";
import type { ToolOutput } from "../tools/types";
import { severityOf, type Severity } from "./severity";
import { verify, type ToolCall } from "./verifier";

/**
 * Turns agent proposals into findings (spec §5.3 steps 6–7). Each proposal names a call id; the verifier
 * re-runs that call, the claim's numbers are grounded, and severity comes from the rubric. A mandatory call
 * with hits that no agent proposed still becomes a finding, written by code, so coverage never depends on a
 * model remembering a check.
 */
export interface Proposal {
  callId: string;
  claim: string;
  kind: "error" | "pattern" | "security";
  by: string;
}

export interface Finding {
  id: string;
  callId: string;
  tool: ToolCall["tool"];
  title: string;
  claim: string;
  kind: Proposal["kind"];
  severity: Severity;
  status: "proven" | "rejected";
  reason?: string;
  proposedBy: string;
  hits: number;
  where: string[];
  resultHash?: string;
  measures?: ToolOutput["measures"];
}

const WHERE_SHOWN = 20;
const hitCount = (output?: ToolOutput) => Number(output?.measures.hits ?? output?.hits.length ?? 0);

function rejected(id: string, call: ToolCall | undefined, proposal: Proposal, reason: string): Finding {
  return {
    id,
    callId: proposal.callId,
    tool: call?.tool ?? "completeness",
    title: call?.title ?? "unknown call",
    claim: proposal.claim,
    kind: proposal.kind,
    severity: "low",
    status: "rejected",
    reason,
    proposedBy: proposal.by,
    hits: 0,
    where: [],
  };
}

async function assess(
  id: string,
  proposal: Proposal,
  call: ToolCall | undefined,
  { dataset, rows }: Pick<Assembly, "dataset" | "rows">,
): Promise<Finding> {
  if (!call) return rejected(id, call, proposal, `call ${proposal.callId} was never offered to the agent`);
  const check = await verify(dataset, call);
  if (check.status === "rejected") return rejected(id, call, proposal, check.reason);
  const hits = hitCount(check.output);
  const grounded = ground(proposal.claim, { hits }, [call.title]);
  if (!grounded.ok)
    return rejected(
      id,
      call,
      proposal,
      `the claim contains numbers code did not compute: ${grounded.untraced.join(", ")}`,
    );
  return {
    id,
    callId: call.id,
    tool: call.tool,
    title: call.title,
    claim: grounded.text,
    kind: proposal.kind,
    severity: severityOf({ tool: call.tool, output: check.output, rows, ruleKind: ruleKind(call) }),
    status: "proven",
    proposedBy: proposal.by,
    hits,
    where: check.output.hits.slice(0, WHERE_SHOWN).map((h) => h.where),
    resultHash: check.resultHash,
    measures: check.output.measures,
  };
}

const ruleKind = (call: ToolCall) => (call.args.rule as { kind?: string } | undefined)?.kind;

const KIND_BY_TOOL = (call: ToolCall): Proposal["kind"] =>
  call.tool === "injection_scan"
    ? "security"
    : severityOf({ tool: call.tool, output: { applicable: true, hits: [], measures: {} }, rows: 1 }) ===
        "observation"
      ? "pattern"
      : "error";

export interface Assembly {
  dataset: Dataset;
  calls: ToolCall[];
  outputs: Map<string, ToolOutput>;
  mandatory: Set<string>;
  proposals: Proposal[];
  rows: number;
}

export async function assembleFindings(input: Assembly): Promise<Finding[]> {
  const byId = new Map(input.calls.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const unique = input.proposals.filter((p) => !seen.has(p.callId) && seen.add(p.callId));
  const uncovered = input.calls.filter(
    (c) => input.mandatory.has(c.id) && !seen.has(c.id) && hitCount(input.outputs.get(c.id)) > 0,
  );
  const fallback: Proposal[] = uncovered.map((c) => ({
    callId: c.id,
    claim: `${c.title}: {{hits}} found.`,
    kind: KIND_BY_TOOL(c),
    by: "code",
  }));
  const all = [...unique, ...fallback];
  return Promise.all(all.map((p, i) => assess(`f${i + 1}`, p, byId.get(p.callId), input)));
}
