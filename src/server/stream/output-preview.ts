import "server-only";

/**
 * A size-capped, pretty-printed copy of an agent's validated output, for the activity feed and the Agents
 * tab. Agent outputs are derived from the masked data card, never from raw rows; prompts, keys and gateway
 * details are never part of them. The cap keeps each streamed event small.
 */
export interface OutputPreview {
  /** Pretty-printed JSON, cut at `cap` characters when longer. */
  text: string;
  /** Size of the full JSON in bytes (UTF-8). */
  bytes: number;
  truncated: boolean;
}

export const PREVIEW_CHARS = 4000;

function serialise(value: unknown): string | undefined {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    // A value JSON cannot represent (a cycle, a BigInt): show nothing rather than fail the stream.
    return undefined;
  }
}

/** The preview of a stored output, or undefined when there is none (failed attempts, non-model steps). */
export function outputPreview(value: unknown, cap = PREVIEW_CHARS): OutputPreview | undefined {
  if (value === null || value === undefined) return undefined;
  const json = serialise(value);
  if (json === undefined) return undefined;
  const bytes = new TextEncoder().encode(json).length;
  if (json.length <= cap) return { text: json, bytes, truncated: false };
  return { text: json.slice(0, cap), bytes, truncated: true };
}
