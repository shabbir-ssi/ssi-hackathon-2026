import { stableHash } from "@/lib/ids";
import type { Dataset } from "../dataset/types";
import { runTool } from "../tools/registry";
import type { ToolName, ToolOutput } from "../tools/types";

/**
 * The verifier (AC-9): a finding is proven only when re-running exactly its tool call, on the stored
 * dataset, reproduces hits. Anything else is rejected with the reason, and the evidence hash lets anyone
 * re-check the result later.
 */
export interface ToolCall {
  id: string;
  tool: ToolName;
  title: string;
  args: Record<string, unknown>;
}

export type Verification =
  | { status: "proven"; output: ToolOutput; resultHash: string }
  | { status: "rejected"; reason: string; output?: ToolOutput };

/** Tools that report measures rather than hits (pay gap): proven when they apply and produce measures. */
const MEASURE_ONLY: ToolName[] = ["pay_gap", "ols", "theil_sen"];
export const isMeasureOnly = (tool: ToolName) => MEASURE_ONLY.includes(tool);

function rerun(dataset: Dataset, call: ToolCall): { output: ToolOutput } | { error: string } {
  try {
    return { output: runTool(dataset, call.tool, call.args) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "the tool call failed" };
  }
}

export async function verify(dataset: Dataset, call: ToolCall): Promise<Verification> {
  const result = rerun(dataset, call);
  if ("error" in result)
    return { status: "rejected", reason: `could not re-run ${call.tool}: ${result.error}` };
  const { output } = result;
  if (!output.applicable)
    return {
      status: "rejected",
      reason: `${call.tool} does not apply: ${output.reason ?? "no reason given"}`,
      output,
    };
  const reproduced = isMeasureOnly(call.tool)
    ? Object.keys(output.measures).length > 1
    : output.hits.length > 0;
  if (!reproduced) return { status: "rejected", reason: `re-running ${call.tool} found nothing`, output };
  return {
    status: "proven",
    output,
    resultHash: await stableHash({ tool: call.tool, args: call.args, output }),
  };
}
