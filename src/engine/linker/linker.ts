import type { Cell, Table } from "../dataset/types";
import { normalise } from "../tools/table";

/**
 * The value linker (spec §5.3 Ask step 3): finds which columns, category values and metrics a question
 * names, trying exact, normalised, synonym and fuzzy (Levenshtein ≤ 2) matches in that order. It also
 * notices when a question names a person from a masked name column, so code can refuse it (AC-13).
 */
export type MatchKind = "exact" | "normalised" | "synonym" | "fuzzy";

export interface Link {
  word: string;
  kind: "column" | "value" | "metric";
  target: string;
  match: MatchKind;
}

export interface Linked {
  links: Link[];
  /** Masked-name values the question mentions (never echoed back to a model). */
  people: number;
}

const SYNONYMS: Record<string, string[]> = {
  amount: ["spend", "spent", "value", "cost", "total"],
  revenue: ["sales", "turnover", "income"],
  vendor: ["supplier", "payee"],
  customer: ["client", "buyer", "account"],
  employee: ["staff", "people", "headcount", "worker"],
  department: ["dept", "team", "division"],
  date: ["month", "year", "period", "when"],
  quantity: ["units", "qty", "volume"],
};
const MAX_VALUES = 500;

export function levenshtein(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0] ?? 0;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j] ?? 0;
      row[j] = Math.min(current + 1, (row[j - 1] ?? 0) + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = current;
    }
  }
  return row[b.length] ?? 0;
}

/** Every 1-, 2- and 3-word phrase of the question, normalised. */
function phrases(question: string): string[] {
  const words = normalise(question).split(" ").filter(Boolean);
  return [3, 2, 1].flatMap((n) =>
    words.slice(0, words.length - n + 1).map((_, i) => words.slice(i, i + n).join(" ")),
  );
}

function matchOf(phrase: string, raw: string, name: string): MatchKind | null {
  if (phrase === raw.toLowerCase()) return "exact";
  if (phrase === name) return "normalised";
  if ((SYNONYMS[name] ?? []).includes(phrase)) return "synonym";
  return phrase.length >= 5 && name.length >= 5 && levenshtein(phrase, name) <= 2 ? "fuzzy" : null;
}

interface Candidate {
  kind: Link["kind"];
  target: string;
  raw: string;
}

function candidates(
  table: Table,
  metrics: readonly { id: string; label: string }[],
): { items: Candidate[]; names: Set<string> } {
  const items: Candidate[] = [];
  const names = new Set<string>();
  table.columns.forEach((c, i) => {
    if (c.specialCategory) return;
    items.push(
      { kind: "column", target: c.id, raw: c.header },
      { kind: "column", target: c.id, raw: c.id.replaceAll("_", " ") },
    );
    const values = new Set((table.values[i] ?? []).filter((v): v is string => typeof v === "string"));
    if (c.masked) for (const v of values) names.add(normalise(v));
    else if (values.size <= MAX_VALUES && c.physical === "string")
      for (const v of values) items.push({ kind: "value", target: `${c.id}=${v}`, raw: v });
  });
  for (const m of metrics) items.push({ kind: "metric", target: m.id, raw: m.label });
  return { items, names };
}

export function linkQuestion(
  question: string,
  table: Table,
  metrics: readonly { id: string; label: string }[] = [],
): Linked {
  const { items, names } = candidates(table, metrics);
  const links: Link[] = [];
  const used = new Set<string>();
  for (const phrase of phrases(question)) {
    for (const item of items) {
      const match = matchOf(phrase, item.raw, normalise(item.raw));
      if (match && !used.has(item.target)) {
        links.push({ word: phrase, kind: item.kind, target: item.target, match });
        used.add(item.target);
      }
    }
  }
  const people = phrases(question).filter((p) => p.includes(" ") && names.has(p)).length;
  return { links: links.slice(0, 20), people };
}

export const valueOf = (link: Link): { column: string; value: Cell } | null => {
  if (link.kind !== "value") return null;
  const [column = "", ...rest] = link.target.split("=");
  return { column, value: rest.join("=") };
};
