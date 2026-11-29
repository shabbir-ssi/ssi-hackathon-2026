import type { Values } from "../grounding/grounding";
import { settledText, type AiText, type Settled } from "../verify/notes";
import { INSIGHT_LISTS, type AiInsights, type Fact, type InsightItem, type InsightList } from "./types";

/**
 * The analyst's analysis points, insights, trends and suggested questions, as code settles them. Each item's
 * placeholders are filled from the fact book and every number left must trace to a fact (AC-21, AC-41); the
 * facts an item names or fills are attached so the screen can show them.
 */
export interface DraftItem {
  text: string;
  /** Fact keys the item rests on. */
  facts: string[];
}

export type Drafts = Record<InsightList, readonly DraftItem[]>;

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;
const MAX_FACTS_PER_ITEM = 4;

export const factValues = (book: readonly Fact[]): Values =>
  Object.fromEntries(book.map((f) => [f.key, f.value]));

const idOf = (list: InsightList, i: number) => `${list}.${i}`;

/** Every item's text, with the fact book as the values its placeholders may use. */
export function insightTexts(drafts: Drafts, book: readonly Fact[]): AiText[] {
  const values = factValues(book);
  return INSIGHT_LISTS.flatMap((list) =>
    drafts[list].map((item, i) => ({ id: idOf(list, i), text: item.text, values })),
  );
}

/** The facts an item cites: the keys it names, then the placeholders in its text, known keys only. */
export function citedFacts(item: DraftItem, book: readonly Fact[]): Fact[] {
  const byKey = new Map(book.map((f) => [f.key, f]));
  const used = [...item.text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "");
  const keys = [...new Set([...item.facts, ...used])];
  return keys.flatMap((k) => byKey.get(k) ?? []).slice(0, MAX_FACTS_PER_ITEM);
}

function settleItem(item: DraftItem, book: readonly Fact[], settled: Settled): InsightItem {
  return {
    text: settled.text,
    facts: settled.withheld ? [] : citedFacts(item, book),
    mark: settled.withheld ? "withheld" : "grounded",
  };
}

/** The three lists as shown: every item kept, a withheld one with the fixed sentence and no facts. */
export function settledInsights(
  drafts: Drafts,
  book: readonly Fact[],
  settled: ReadonlyMap<string, Settled>,
): AiInsights {
  const one = (list: InsightList) =>
    drafts[list].map((item, i) => settleItem(item, book, settledText(settled, idOf(list, i))));
  return { analysis: one("analysis"), insights: one("insights"), trends: one("trends") };
}

/** A suggested question that asks the user to supply or change data is never shown: Ask answers from the file. */
const ASKS_FOR_DATA =
  /\b(upload|provide|supply|attach|re-?export)\b|\badd(ing)?\b.{0,20}\b(column|field|data)\b|\bmissing (column|field)s?\b/i;

export const questionTexts = (questions: readonly string[]): AiText[] =>
  questions.map((text, i) => ({ id: `q${i}`, text }));

/** The questions that passed grounding and do not ask for other data, at most three. */
export function settledQuestions(
  questions: readonly string[],
  settled: ReadonlyMap<string, Settled>,
): string[] {
  return questions
    .map((_, i) => settledText(settled, `q${i}`))
    .filter((s) => !s.withheld && !ASKS_FOR_DATA.test(s.text))
    .map((s) => s.text)
    .slice(0, 3);
}
