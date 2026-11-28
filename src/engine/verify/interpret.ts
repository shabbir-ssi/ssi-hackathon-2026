import { FIX_TYPES, type Finding, type Fix } from "./findings";
import type { AiText, Settled } from "./notes";

/**
 * AI interpretation of ticked findings (spec §10.7, AC-42). The claim stays code's; the specialist adds
 * what it means, an optional fix from the fixed list, and the findings that explain it. Code keeps only a
 * fix type from the list, columns that exist, and related ids that exist.
 */
export interface Interpretation {
  id: string;
  meaning: string;
  fix: { type: string; columns: string[]; detail?: string | null } | null;
  relatedTo: string[];
}

/** The meaning as a text to ground: `{{hits}}` is the finding's own count. */
export function meaningText(finding: Finding, interpretation: Interpretation): AiText {
  return { id: finding.id, text: interpretation.meaning, values: { hits: finding.hits } };
}

function fixOf(raw: Interpretation["fix"], columns: ReadonlySet<string>): Fix | undefined {
  const type = FIX_TYPES.find((t) => t === raw?.type);
  if (!raw || !type) return undefined;
  const known = raw.columns.filter((c) => columns.has(c));
  if (known.length === 0 && raw.columns.length > 0) return undefined;
  return { type, columns: known, ...(raw.detail ? { detail: raw.detail } : {}) };
}

export interface InterpretInput {
  interpretations: readonly Interpretation[];
  /** Grounded meanings by finding id; a withheld one carries the fixed withheld sentence. */
  meanings: ReadonlyMap<string, Settled>;
  /** Column ids of the audited table. */
  columns: ReadonlySet<string>;
}

/** Attaches interpretations to ticked findings. A finding is never dropped or changed otherwise. */
export function attachInterpretations(findings: readonly Finding[], input: InterpretInput): Finding[] {
  const byId = new Map(input.interpretations.map((i) => [i.id, i]));
  const ids = new Set(findings.map((f) => f.id));
  return findings.map((f) => {
    const interpretation = byId.get(f.id);
    const meaning = input.meanings.get(f.id);
    if (!interpretation || !meaning || f.mark !== "verified") return f;
    const fix = meaning.withheld ? undefined : fixOf(interpretation.fix, input.columns);
    const relatedTo = interpretation.relatedTo.filter((id) => id !== f.id && ids.has(id));
    return {
      ...f,
      meaning: meaning.text,
      ...(fix ? { fix } : {}),
      ...(relatedTo.length > 0 ? { relatedTo } : {}),
    };
  });
}
