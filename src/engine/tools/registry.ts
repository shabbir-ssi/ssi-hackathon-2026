import { ValidationError } from "@/lib/errors";
import type { Dataset } from "../dataset/types";
import {
  categoryVariants,
  cycleDetection,
  foreignKey,
  idMangledToDate,
  injectionScan,
  keyUniqueness,
} from "../detectors/integrity";
import { arithmeticIdentity, conditionalConstant } from "../detectors/discovery";
import { crossFieldRule } from "../detectors/rules";
import {
  errorValues,
  formatLimitTruncation,
  hardcodedConstant,
  inconsistentFormula,
  rangeOmitsAdjacent,
} from "../detectors/spreadsheet";
import { aggregationMismatch, totalsTieOut } from "../detectors/totals";
import { impactRatio, payGap } from "./hr";
import { classBalance, groupRates, targetLeakage } from "./outcome";
import { completeness, consistency, currency, uniqueness, validity } from "./quality";
import { collinearPair, functionalDependency, noiseColumn, thresholdDependency } from "./relationships";
import {
  benford,
  fisherExactTool,
  mannKendall,
  modifiedZ,
  ols,
  outliers,
  pettitt,
  spearmanBh,
  theilSen,
  tukeyFences,
} from "./statistics";
import { constantColumn, duplicateIgnoringId, hiddenNulls, idGaps, timeAxis } from "./structure";
import { TOOL_NAMES, type Tool, type ToolName, type ToolOutput } from "./types";

/**
 * The one table from tool name to code. Agents propose `{ tool, args }`; this is the only way a proposal
 * becomes a computation, and the verifier re-runs exactly the same call.
 */
/** Erases a tool's argument type for the registry; arguments are validated by `tool.args` before `run`. */
function register<A>(tool: Tool<A>): Tool<unknown> {
  return { ...tool, run: (dataset, args) => tool.run(dataset, args as A) };
}

const ALL: Tool<unknown>[] = [
  register(completeness),
  register(validity),
  register(uniqueness),
  register(consistency),
  register(currency),
  register(formatLimitTruncation),
  register(rangeOmitsAdjacent),
  register(inconsistentFormula),
  register(hardcodedConstant),
  register(errorValues),
  register(idMangledToDate),
  register(totalsTieOut),
  register(aggregationMismatch),
  register(keyUniqueness),
  register(crossFieldRule),
  register(foreignKey),
  register(cycleDetection),
  register(categoryVariants),
  register(injectionScan),
  register(modifiedZ),
  register(tukeyFences),
  register(mannKendall),
  register(theilSen),
  register(pettitt),
  register(ols),
  register(spearmanBh),
  register(fisherExactTool),
  register(benford),
  register(impactRatio),
  register(payGap),
  register(constantColumn),
  register(hiddenNulls),
  register(duplicateIgnoringId),
  register(idGaps),
  register(functionalDependency),
  register(thresholdDependency),
  register(conditionalConstant),
  register(arithmeticIdentity),
  register(noiseColumn),
  register(collinearPair),
  register(outliers),
  register(classBalance),
  register(groupRates),
  register(targetLeakage),
  register(timeAxis),
];

export const TOOLS: ReadonlyMap<ToolName, Tool<unknown>> = new Map(ALL.map((t) => [t.name, t]));

export function isToolName(name: string): name is ToolName {
  return (TOOL_NAMES as readonly string[]).includes(name);
}

/** Validates the arguments against the tool's schema, then runs it. */
export function runTool(dataset: Dataset, name: string, args: unknown): ToolOutput {
  const tool = isToolName(name) ? TOOLS.get(name) : undefined;
  if (!tool) throw new ValidationError(`unknown tool ${name}`);
  const parsed = tool.args.safeParse(args);
  if (!parsed.success) {
    throw new ValidationError(`invalid arguments for ${name}`, {
      issues: parsed.error.issues.map((i) => i.message),
    });
  }
  return tool.run(dataset, parsed.data);
}
