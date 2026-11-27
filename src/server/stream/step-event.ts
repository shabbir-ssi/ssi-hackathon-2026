import "server-only";
import type { RunEvent } from "../db/queries/events";
import { outputPreview, type OutputPreview } from "./output-preview";

/**
 * A stored step row as the browser sees it: the event, plus, for a model call, its usage (kept in the row's
 * columns) and a capped preview of the agent's validated output (kept in `steps.output`). Error text is
 * scrubbed of anything that looks like a URL or a credential before it leaves the server.
 */
export interface StepRecordLike {
  model: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: string;
  ms: number;
  output: unknown;
  event: unknown;
}

export interface StreamedUsage {
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  ms: number;
}

export type StreamedEvent = RunEvent & { usage?: StreamedUsage; output?: OutputPreview };

const SECRET =
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}|\bBearer\s+\S+|\b(?:api[_-]?key|authorization)\s*[:=]\s*\S+/gi;
const URL_LIKE = /\bhttps?:\/\/\S+/gi;

/** Error text safe to show: URLs and credential-like tokens replaced, length capped. */
export function redact(text: string, max = 2000): string {
  return text.replace(SECRET, "[redacted]").replace(URL_LIKE, "[url]").slice(0, max);
}

const TEXT_FIELDS = ["error", "reason"] as const;

function scrubData(data: Record<string, unknown>): Record<string, unknown> {
  const out = { ...data };
  for (const key of TEXT_FIELDS) {
    const value = out[key];
    if (typeof value === "string") out[key] = redact(value);
  }
  return out;
}

export function streamEvent(row: StepRecordLike): StreamedEvent {
  const event = row.event as RunEvent;
  const scrubbed: StreamedEvent = { ...event, data: scrubData(event.data ?? {}) };
  if (row.model === null) return scrubbed;
  const usage = {
    model: row.model,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    costUsd: Number(row.costUsd),
    ms: row.ms,
  };
  const output = outputPreview(row.output);
  return { ...scrubbed, usage, ...(output ? { output } : {}) };
}
