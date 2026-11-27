import type { Table } from "../dataset/types";
import { buildCube, type CubeCell } from "./build";
import { cubeDefinitionSchema, type CubeDefinition } from "./definition";
import { suppressSmallGroups } from "./suppress";
import { tieOut } from "./tie-out";
import { timeDimension, validateCube } from "./validate";

/**
 * The design → build loop (spec §3 stage 4, AC-29): the architect proposes, code checks, and the problems go
 * back as feedback. After MAX_DESIGNS rejected designs the step fails with the last reasons.
 */
export const MAX_DESIGNS = 2;

export interface DesignAttempt {
  attempt: number;
  problems: string[];
}

export type DesignOutcome =
  | { ok: true; definition: CubeDefinition; cells: CubeCell[]; attempts: DesignAttempt[] }
  | { ok: false; reason: string; attempts: DesignAttempt[] };

type Checked = { definition: CubeDefinition; cells: CubeCell[] } | { problems: string[] };

/** Shape, data and tie-out checks for one proposal; builds the (suppressed) cells when all pass. */
export function checkProposal(proposal: unknown, table: Table): Checked {
  const parsed = cubeDefinitionSchema.safeParse(proposal);
  if (!parsed.success)
    return { problems: parsed.error.issues.map((i) => `${i.path.join(".") || "cube"}: ${i.message}`) };
  const definition = parsed.data;
  const problems = validateCube(definition, table);
  if (problems.length > 0) return { problems };
  const cells = buildCube(definition, table);
  const ties = tieOut(definition, table, cells, timeDimension(definition, table)?.name);
  if (ties.length > 0) return { problems: ties };
  const k = definition.privacy?.minGroupSize;
  return { definition, cells: k ? suppressSmallGroups(cells, k) : cells };
}

export async function designCube(
  propose: (feedback: readonly string[]) => Promise<unknown>,
  table: Table,
): Promise<DesignOutcome> {
  const attempts: DesignAttempt[] = [];
  let feedback: string[] = [];
  for (let attempt = 1; attempt <= MAX_DESIGNS; attempt += 1) {
    const checked = checkProposal(await propose(feedback), table);
    if ("definition" in checked)
      return { ok: true, ...checked, attempts: [...attempts, { attempt, problems: [] }] };
    attempts.push({ attempt, problems: checked.problems });
    feedback = checked.problems;
  }
  return { ok: false, reason: `cube rejected ${MAX_DESIGNS} times: ${feedback.join("; ")}`, attempts };
}
