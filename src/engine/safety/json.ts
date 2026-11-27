import secureJson from "secure-json-parse";
import { ValidationError } from "@/lib/errors";
import { LIMITS } from "./limits";

/** Depth of nested arrays and objects, without recursion. */
export function jsonDepth(value: unknown): number {
  let max = 0;
  const stack: [unknown, number][] = [[value, 0]];
  while (stack.length > 0) {
    const [node, depth] = stack.pop() as [unknown, number];
    if (node === null || typeof node !== "object") continue;
    max = Math.max(max, depth + 1);
    for (const child of Object.values(node)) stack.push([child, depth + 1]);
  }
  return max;
}

/** Parses untrusted JSON: throws on `__proto__` / `constructor.prototype` keys and on deep nesting. */
export function parseSafeJson(text: string): unknown {
  let parsed: unknown;
  try {
    parsed = secureJson.parse(text);
  } catch (error) {
    const forbidden = error instanceof Error && /forbidden/i.test(error.message);
    const reason = forbidden ? "it contains forbidden keys" : "it is not valid JSON";
    throw new ValidationError(`This JSON file was refused: ${reason}.`, {}, "invalid_dataset");
  }
  if (jsonDepth(parsed) > LIMITS.depth) {
    throw new ValidationError(`JSON nesting is deeper than ${LIMITS.depth} levels.`, {}, "invalid_dataset");
  }
  return parsed;
}
