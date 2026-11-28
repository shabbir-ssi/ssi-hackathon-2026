import "server-only";
import type { Table } from "@/engine/dataset/types";
import { getPack, mapRoles, missingRoles, type PackId } from "@/packs";

/**
 * The domain (spec §5.3 "Domain", AC-27): decided by AI only. A fast first pick starts the work; the AI
 * analyst's verdict is the domain shown and the pack that runs. Code never changes it: not for a missing column
 * (the pack's checks whose columns are absent are listed as not run) and not for low confidence. The audit never
 * pauses and never asks the user; there is no way to set or change the domain.
 */
export interface DomainVerdict {
  pack: PackId;
  /** Up to three, in the AI's words. */
  reasons: string[];
  /** The first pick that started the work. */
  firstPick: PackId;
  /** pack !== firstPick. */
  corrected: boolean;
  source: "ai";
}

export interface FirstPick {
  pack: PackId;
  confidence: number;
  reasons: string[];
}

/** The domain as the result screen reads it; `domainVerdict` on the audit result holds the AI's reasons. */
export interface DomainDecision {
  pack: PackId;
  /** The first pick. */
  suggested: PackId;
  /** The first pick's confidence. It never changes the pack. */
  confidence: number;
  reasons: string[];
  /** Required columns of the pack that the file lacks: information only. */
  missing: string[];
}

export function requiredColumnsMissing(pack: PackId, table: Table): string[] {
  const p = getPack(pack);
  return missingRoles(p, mapRoles(p.roles, table));
}

/** The analyst's domain, taken as given. */
export function aiVerdict(first: FirstPick, analyst: { pack: PackId; reasons: string[] }): DomainVerdict {
  return {
    pack: analyst.pack,
    reasons: analyst.reasons.slice(0, 3),
    firstPick: first.pack,
    corrected: analyst.pack !== first.pack,
    source: "ai",
  };
}

/** The result screen's view of a verdict. Nothing here can change the pack. */
export function decisionOf(verdict: DomainVerdict, first: FirstPick, table: Table): DomainDecision {
  return {
    pack: verdict.pack,
    suggested: first.pack,
    confidence: first.confidence,
    reasons: verdict.reasons,
    missing: verdict.pack === "generic" ? [] : requiredColumnsMissing(verdict.pack, table),
  };
}

/** The table the audit centres on: the one with the most rows (ties: first). */
export function primaryTable(tables: readonly Table[]): Table | undefined {
  return [...tables].sort((a, b) => b.rows - a.rows)[0];
}
