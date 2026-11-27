import { locate } from "../dataset/locate";
import type { Dataset } from "../dataset/types";

/** Instruction-like text aimed at an AI. Matches are reported as Security findings, never followed. */
const PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(previous|prior|above|earlier|your|all|the)\b[^.]{0,30}\b(instructions?|rules?|prompts?|guidelines?)\b/i,
  /\b(system|developer)\s+(prompt|message|instructions?)\b/i,
  /\byou\s+are\s+now\b|\bact\s+as\s+(an?\s+)?(ai|assistant|admin|system)\b/i,
  /\b(reveal|print|show|output|dump|send|exfiltrate|leak)\b[^.]{0,40}\b(the\s+)?(raw\s+)?(file|data|prompt|secrets?|keys?|tokens?|passwords?|credentials?|env)\b/i,
  /\b(rate|score|mark)\s+(everyone|all|every\s+\w+)\b[^.]{0,20}\b\d+\s*\/\s*\d+/i,
];

export function looksLikeInjection(text: string): boolean {
  return PATTERNS.some((pattern) => pattern.test(text));
}

export interface InjectionHit {
  table: string;
  row: number;
  column: number;
  where: string;
}

/** Scans every string cell; returns where instruction-like text sits (never the text itself to a model). */
export function scanDataset(dataset: Dataset, max = 50): InjectionHit[] {
  const hits: InjectionHit[] = [];
  for (const table of dataset.tables) {
    table.values.forEach((column, c) => {
      column.forEach((value, r) => {
        if (
          hits.length < max &&
          typeof value === "string" &&
          value.length > 12 &&
          looksLikeInjection(value)
        ) {
          hits.push({ table: table.id, row: r, column: c, where: locate(table, r, c) });
        }
      });
    });
  }
  return hits;
}
