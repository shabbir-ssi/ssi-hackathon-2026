import { ValidationError } from "@/lib/errors";
import { LIMITS } from "./limits";

const DOCTYPE = /<!DOCTYPE/i;
const TAG = /<(\/?)([A-Za-z_][\w.:-]*)[^>]*?(\/?)>/g;

/** Rejects any DOCTYPE (XXE, billion laughs) and nesting deeper than the limit, before parsing. */
export function assertSafeXml(text: string): void {
  if (DOCTYPE.test(text)) {
    throw new ValidationError("XML files with a DOCTYPE are refused for safety.", {}, "invalid_dataset");
  }
  let depth = 0;
  for (const match of text.matchAll(TAG)) {
    const [, closing, , selfClosing] = match;
    if (closing) depth -= 1;
    else if (!selfClosing) depth += 1;
    if (depth > LIMITS.depth) {
      throw new ValidationError(`XML nesting is deeper than ${LIMITS.depth} levels.`, {}, "invalid_dataset");
    }
  }
}
