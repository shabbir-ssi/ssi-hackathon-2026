/**
 * Turns a run's stored error into something a person can act on: a plain sentence, plus the technical text
 * for a <details> when it adds anything. Known causes get a specific explanation.
 */
export interface FailureText {
  summary: string;
  detail: string | null;
}

const MAX_SUMMARY = 180;

const KNOWN: [pattern: RegExp, summary: string][] = [
  [
    /finish:\s*length/i,
    "An agent’s reply was cut off — this file may have too many columns. Try a smaller file or fewer sheets.",
  ],
  [/budget/i, "The audit hit its spending cap before it could finish."],
  [/timed?\s*out|timeout/i, "A model took too long to reply."],
];

export function failureText(raw: string | null | undefined): FailureText {
  const message = (raw ?? "").trim();
  if (!message) return { summary: "The audit failed for an unknown reason.", detail: null };
  const known = KNOWN.find(([pattern]) => pattern.test(message));
  if (known) return { summary: known[1], detail: message };
  const firstLine = message.split("\n")[0]?.trim() ?? message;
  const summary = firstLine.length > MAX_SUMMARY ? `${firstLine.slice(0, MAX_SUMMARY - 1)}…` : firstLine;
  return { summary, detail: summary === message ? null : message };
}
