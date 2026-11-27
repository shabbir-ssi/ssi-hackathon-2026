import type { ReactNode } from "react";

/** Small labels. Tones map to the semantic tokens; "code" and "model" mark who did the work. */
const TONES = {
  neutral: "bg-sunken text-muted",
  code: "bg-accent-soft text-accent",
  model: "bg-model-soft text-model",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
} as const;

export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>
      {children}
    </span>
  );
}

/** Severity → tone (spec §5.9.6). */
export const SEVERITY_TONE: Record<string, Tone> = {
  critical: "bad",
  high: "bad",
  medium: "warn",
  low: "neutral",
  observation: "model",
  security: "bad",
};
