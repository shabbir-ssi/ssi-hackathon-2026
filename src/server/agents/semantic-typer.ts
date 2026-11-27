import "server-only";
import { z } from "zod";
import { data, defineAgent, system } from "./agent";

/** Labels what each non-personal column measures (currency, percent, hours…) so packs and cubes read it right. */
export const BUSINESS_SEMANTICS = [
  "id",
  "currency",
  "percent",
  "quantity",
  "hours",
  "date",
  "category",
  "text",
] as const;

export const columnSemanticsSchema = z.strictObject({
  columns: z
    .array(
      z.strictObject({
        table: z.string(),
        column: z.string(),
        semantic: z.enum(BUSINESS_SEMANTICS),
        unit: z.string().max(12).nullable(),
      }),
    )
    .max(500),
});
export type ColumnSemantics = z.infer<typeof columnSemanticsSchema>;

export const semanticTyper = defineAgent<{ card: string }, ColumnSemantics>({
  role: "semantic_typer",
  schema: columnSemanticsSchema,
  system: system(
    "For every column listed in the data card, choose what it measures. Use `currency` for money (unit = ISO code if obvious, else null), `percent` for rates and shares, `hours` for time spent, `quantity` for counts of things, `id` for identifiers and codes, `date` for dates, `category` for short repeated labels, `text` for free text. Skip columns marked masked.",
  ),
  prompt: ({ card }) => data("data_card", card),
});
