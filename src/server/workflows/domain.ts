import "server-only";
import { MissingColumnsError } from "@/lib/errors";
import type { Table } from "@/engine/dataset/types";
import { getPack, mapRoles, missingRoles, PACKS, packSignal, type PackId } from "@/packs";

/**
 * The domain (spec §10.6, AC-47, §9 #38 and #40): decided and verified by AI only. The Domain classifier makes
 * a fast first pick so work can start; the AI analyst's verdict is the domain shown and the pack that runs.
 * Code never overrules it: no fallback to Generic for low confidence or a missing column (a pack's checks whose
 * columns are absent are listed as not run). Only the user's own choice replaces it: when the first pick is
 * unsure (confidence below 0.6) or Generic, a live audit stops before any paid stage and asks (`needsChoice`,
 * `domainQuestion`), and the pack the user picks runs as theirs. A pack picked by hand is still refused when
 * its required columns are missing (amended AC-21).
 */
export const CONFIDENCE_FLOOR = 0.6;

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
  /** The classifier's own reasons. */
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

/**
 * Whether a live audit stops to ask (§9 #40): the AI itself is unsure of its first pick, or found no pack that
 * fits. Missing columns never ask: that would be code second-guessing the AI's domain (AC-47).
 */
export const needsChoice = (first: FirstPick): boolean =>
  first.confidence < CONFIDENCE_FLOOR || first.pack === "generic";

/** What the chooser shows: the first pick as the AI gave it; `missing` is information only. */
export function domainQuestion(first: FirstPick, table: Table, spentUsd: number): DomainQuestion {
  return {
    suggested: first.pack,
    suggestedLabel: getPack(first.pack).label,
    confidence: first.confidence,
    reasons: first.reasons,
    missing: first.pack === "generic" ? [] : requiredColumnsMissing(first.pack, table),
    options: rankPacks(table),
    spentUsd,
  };
}

/** The table the audit centres on: the one with the most rows (ties: first). */
export function primaryTable(tables: readonly Table[]): Table | undefined {
  return [...tables].sort((a, b) => b.rows - a.rows)[0];
}
