import "server-only";
import { MissingColumnsError } from "@/lib/errors";
import type { Table } from "@/engine/dataset/types";
import { getPack, mapRoles, missingRoles, type PackId } from "@/packs";

/**
 * Domain decision (spec §5.3 step 3, AC-21). Below 0.6 confidence the Generic pack runs and the user is asked
 * to pick. A chosen pack whose required columns are missing falls back to Generic with the missing names; a
 * pack the user picks explicitly is refused instead (MissingColumnsError, 422).
 */
export const CONFIDENCE_FLOOR = 0.6;

export interface DomainDecision {
  pack: PackId;
  suggested: PackId;
  confidence: number;
  askUser: boolean;
  overridden: boolean;
  reasons: string[];
  missing: string[];
}

export function requiredColumnsMissing(pack: PackId, table: Table): string[] {
  const p = getPack(pack);
  return missingRoles(p, mapRoles(p.roles, table));
}

/** The user's explicit choice: accepted only when the pack's required columns are present. */
export function overrideDomain(pack: PackId, table: Table): DomainDecision {
  const missing = requiredColumnsMissing(pack, table);
  if (missing.length > 0) throw new MissingColumnsError(missing);
  return {
    pack,
    suggested: pack,
    confidence: 1,
    askUser: false,
    overridden: true,
    reasons: ["chosen by you"],
    missing: [],
  };
}

export function decideDomain(
  choice: { pack: PackId; confidence: number; reasons: string[] },
  table: Table,
): DomainDecision {
  const missing = choice.pack === "generic" ? [] : requiredColumnsMissing(choice.pack, table);
  const unsure = choice.confidence < CONFIDENCE_FLOOR;
  const pack: PackId = unsure || missing.length > 0 ? "generic" : choice.pack;
  return {
    pack,
    suggested: choice.pack,
    confidence: choice.confidence,
    askUser: pack !== choice.pack || choice.pack === "generic",
    overridden: false,
    reasons:
      missing.length > 0 ? [...choice.reasons, `missing columns: ${missing.join(", ")}`] : choice.reasons,
    missing,
  };
}

/** The table the audit centres on: the one with the most rows (ties: first). */
export function primaryTable(tables: readonly Table[]): Table | undefined {
  return [...tables].sort((a, b) => b.rows - a.rows)[0];
}
