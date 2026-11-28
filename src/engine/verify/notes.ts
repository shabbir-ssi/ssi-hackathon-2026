import { ground, type Values } from "../grounding/grounding";

/**
 * AI text and numbers (spec §10.2, AC-41). Everything the AI says in its own words (a finding's statement,
 * a note, an interpretation, a reason) may carry only the placeholders code offered. A text with any other
 * number goes back to the agent once to be restated without it; if the number is still there the text is
 * withheld and replaced by a fixed sentence, so the number is never stored or shown.
 */
export const WITHHELD = "Withheld: it stated a number code did not compute.";

/** Something worth knowing that no catalogue call can test. Never carries the tick. */
export interface Note {
  text: string;
  by: string;
  about?: string;
  /** Always unticked: "not_checkable", or "withheld" when the text stated a number twice. */
  mark?: "not_checkable" | "withheld";
}

export interface AiText {
  id: string;
  text: string;
  /** The placeholders this text may use, with the values code computed for them. */
  values?: Values;
}

export interface Settled {
  text: string;
  withheld: boolean;
}

/** Asks the agent to restate the failed texts; returns the new text per id (missing ids stay failed). */
export type Restate = (failed: { id: string; text: string }[]) => Promise<ReadonlyMap<string, string>>;

function check(item: AiText, text: string, labels: readonly string[]): Settled | null {
  const grounded = ground(text, item.values ?? {}, labels);
  return grounded.ok ? { text: grounded.text, withheld: false } : null;
}

/**
 * Grounds every text. `restate` is called at most once, and only with the texts that failed; a text that
 * fails again (or is not restated) is withheld.
 */
export async function settleTexts(
  texts: readonly AiText[],
  labels: readonly string[],
  restate: Restate,
): Promise<Map<string, Settled>> {
  const settled = new Map<string, Settled>();
  const failed: AiText[] = [];
  for (const item of texts) {
    const ok = check(item, item.text, labels);
    if (ok) settled.set(item.id, ok);
    else failed.push(item);
  }
  if (failed.length === 0) return settled;
  const restated = await restate(failed.map(({ id, text }) => ({ id, text })));
  for (const item of failed) {
    const again = restated.get(item.id);
    const ok = again === undefined ? null : check(item, again, labels);
    settled.set(item.id, ok ?? { text: WITHHELD, withheld: true });
  }
  return settled;
}

/** The settled text for an id; a text that was never screened is withheld rather than shown raw. */
export const settledText = (settled: ReadonlyMap<string, Settled>, id: string): Settled =>
  settled.get(id) ?? { text: WITHHELD, withheld: true };
