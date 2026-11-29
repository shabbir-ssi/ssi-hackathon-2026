/**
 * The fact book (owner, 2026-11-29): values code computed from the file that the AI analyst may cite by key
 * in its analysis points, insights and data trends. The model never computes a number: each item's text uses
 * `{{key}}` placeholders that code fills, and each item carries the facts it rests on so the screen shows them.
 */
export interface Fact {
  /** Placeholder-safe: letters, digits, `_`, `.` and `-` only. */
  key: string;
  /** What the value is, in plain words, naming the column it comes from. */
  label: string;
  value: number | string;
}

/** One analysis point, insight or trend as shown: the grounded sentence and the facts it cites. */
export interface InsightItem {
  text: string;
  facts: Fact[];
  /** "withheld" when the sentence stated a number no fact explains, even after one restatement. */
  mark: "grounded" | "withheld";
}

/** The analyst's three lists, each item settled by code. */
export interface AiInsights {
  analysis: InsightItem[];
  insights: InsightItem[];
  trends: InsightItem[];
}

export const INSIGHT_LISTS = ["analysis", "insights", "trends"] as const;
export type InsightList = (typeof INSIGHT_LISTS)[number];
