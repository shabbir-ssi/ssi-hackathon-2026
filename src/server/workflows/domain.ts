import "server-only";
import { MissingColumnsError } from "@/lib/errors";
import type { Table } from "@/engine/dataset/types";
import { getPack, mapRoles, missingRoles, type PackId } from "@/packs";

/**
 * The domain (spec §10.6, AC-47): decided and verified by AI only. The Domain classifier makes a fast first
 * pick so work can start; the AI analyst's verdict is the domain shown and the pack that runs. Code never
 * overrules it: no confidence floor and no fallback for a missing column (a pack's checks whose columns are
 * absent are listed as not run). Only the user's own choice replaces it, and a pack picked by hand is still
 * refused when its required columns are missing (amended AC-21).
 */
export interface DomainVerdict {
  pack: PackId;
  /** Up to three, in the AI's words ("chosen by you" for a user's pick). */
  reasons: string[];
  /** From the Domain classifier. */
  firstPick: PackId;
  /** pack !== firstPick. */
  corrected: boolean;
  source: "ai" | "user";
}

export interface FirstPick {
  pack: PackId;
  confidence: number;
  reasons: string[];
}

/** The domain as the result screen has always read it; `domainVerdict` on the audit result says who decided. */
export interface DomainDecision {
  pack: PackId;
  /** The first pick (the Domain classifier's), or the user's choice. */
  suggested: PackId;
  /** The classifier's confidence in its first pick (1 for a user's choice). It never changes the pack. */
  confidence: number;
  /** True when the AI found no pack that fits, so the picker is offered. */
  askUser: boolean;
  overridden: boolean;
  reasons: string[];
  /** Required columns of the pack that the file lacks: information only. */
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

export const userVerdict = (pack: PackId): DomainVerdict => ({
  pack,
  reasons: ["chosen by you"],
  firstPick: pack,
  corrected: false,
  source: "user",
});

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

/** The legacy view of a verdict. Nothing here can change the pack. */
export function decisionOf(verdict: DomainVerdict, first: FirstPick | null, table: Table): DomainDecision {
  if (verdict.source === "user" || !first) return overrideDomain(verdict.pack, table);
  return {
    pack: verdict.pack,
    suggested: first.pack,
    confidence: first.confidence,
    askUser: verdict.pack === "generic",
    overridden: false,
    reasons: verdict.reasons,
    missing: verdict.pack === "generic" ? [] : requiredColumnsMissing(verdict.pack, table),
  };
}

/** The table the audit centres on: the one with the most rows (ties: first). */
export function primaryTable(tables: readonly Table[]): Table | undefined {
  return [...tables].sort((a, b) => b.rows - a.rows)[0];
}
