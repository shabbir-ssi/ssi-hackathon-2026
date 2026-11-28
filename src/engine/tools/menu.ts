import { z } from "zod";
import { TOOLS } from "./registry";
import type { ToolName } from "./types";

/**
 * The catalogue as a menu for the AI analyst (spec §10.7): each tool's name, its rule in one line and the
 * shape of its arguments, read from the same schema that validates a call. The AI can only name one of
 * these; the registry decides what runs.
 */
export interface MenuItem {
  tool: ToolName;
  rule: string;
  args: string;
}

interface Json {
  type?: string | string[];
  properties?: Record<string, Json>;
  required?: string[];
  items?: Json;
  enum?: unknown[];
  const?: unknown;
  anyOf?: Json[];
  oneOf?: Json[];
}

function objectShape(schema: Json): string {
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties ?? {}).map(
    ([key, value]) => `${key}${required.has(key) ? "" : "?"}: ${shape(value)}`,
  );
  return `{ ${fields.join(", ")} }`;
}

function shape(schema: Json): string {
  const options = schema.anyOf ?? schema.oneOf;
  if (options) return options.map(shape).join(" | ");
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
  if (schema.type === "array") return `[${shape(schema.items ?? {})}]`;
  if (schema.type === "object") return objectShape(schema);
  return [schema.type ?? "any"].flat().join(" | ");
}

/** A compact, one-line description of a Zod schema's accepted input. */
export function describeArgs(schema: z.ZodType): string {
  return shape(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Json);
}

let cached: MenuItem[] | undefined;

export function toolMenu(): MenuItem[] {
  cached ??= [...TOOLS.values()].map((t) => ({ tool: t.name, rule: t.rule, args: describeArgs(t.args) }));
  return cached;
}
