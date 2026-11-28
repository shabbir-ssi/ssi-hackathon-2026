import "server-only";
import { MissingColumnsError } from "@/lib/errors";
import type { Table } from "@/engine/dataset/types";
import { getPack, mapRoles, missingRoles, PACKS, packSignal, type PackId } from "@/packs";

/**
 * Domain decision (spec §5.3 step 3, AC-21, §9 #38). Below 0.6 confidence, or when the chosen pack's required
 * columns are missing, the decision asks the user (`askUser`): the audit stops before any paid stage and offers
 * every pack ranked by column match (`domainQuestion`). A pack the user picks explicitly is refused when its
 * required columns are missing (MissingColumnsError, 422).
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

/** One pack offered to the user: its column match (packSignal, 0–1) and the required columns it lacks. */
export interface DomainOption {
  id: PackId;
  label: string;
  signal: number;
  missing: string[];
  runnable: boolean;
}

/** What an audit that stopped to ask shows (stored as the run's report and sent as `domain.needs_choice`). */
export interface DomainQuestion {
  suggested: PackId;
  suggestedLabel: string;
  confidence: number;
  /** The classifier's own reasons (without the "missing columns" note the decision adds). */
  reasons: string[];
  missing: string[];
  /** Every pack, best column match first; Generic (always runnable) last. */
  options: DomainOption[];
  /** What the run spent before it stopped. */
  spentUsd: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Every pack ranked by how well the table fills its roles; ties keep catalogue order, Generic goes last. */
export function rankPacks(table: Table): DomainOption[] {
  const options = [...PACKS.values()].map((p): DomainOption => {
    const missing = p.id === "generic" ? [] : requiredColumnsMissing(p.id, table);
    const signal = round2(packSignal(p, table));
    return { id: p.id, label: p.label, signal, missing, runnable: missing.length === 0 };
  });
  const last = (o: DomainOption) => Number(o.id === "generic");
  return options.sort((a, b) => last(a) - last(b) || b.signal - a.signal);
}

export function domainQuestion(decision: DomainDecision, table: Table, spentUsd: number): DomainQuestion {
  const reasons = decision.missing.length > 0 ? decision.reasons.slice(0, -1) : decision.reasons;
  return {
    suggested: decision.suggested,
    suggestedLabel: getPack(decision.suggested).label,
    confidence: decision.confidence,
    reasons,
    missing: decision.missing,
    options: rankPacks(table),
    spentUsd,
  };
}

/** The table the audit centres on: the one with the most rows (ties: first). */
export function primaryTable(tables: readonly Table[]): Table | undefined {
  return [...tables].sort((a, b) => b.rows - a.rows)[0];
}
