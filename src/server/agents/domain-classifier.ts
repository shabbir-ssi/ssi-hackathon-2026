import "server-only";
import { z } from "zod";
import { PACK_IDS } from "@/packs/types";
import { data, defineAgent, system } from "./agent";

/** A fast first pick of the business domain (pack), so the cube design can start. The AI analyst gives the verdict (§10.6). */
export const domainChoiceSchema = z.strictObject({
  pack: z.enum(PACK_IDS),
  confidence: z.number().min(0).max(1),
  reasons: z.array(z.string().max(300)).min(1).max(3),
});
export type DomainChoice = z.infer<typeof domainChoiceSchema>;

export interface DomainInput {
  card: string;
  /** Code's column-match score per pack (0–1), a hint not a verdict. */
  signals: Record<string, number>;
  packs: { id: string; label: string; rowType: string }[];
}

export const domainClassifier = defineAgent<DomainInput, DomainChoice>({
  role: "domain_classifier",
  schema: domainChoiceSchema,
  system: system(
    "Decide which business domain the file belongs to, choosing one pack id from the list. Base the choice on column names, types and value patterns in the data card; the signals are code's column-match scores. Confidence is how sure you are (0–1): use ≤ 0.6 when the file could belong to two packs or none, and choose `generic` when no pack fits.",
  ),
  prompt: ({ card, signals, packs }) =>
    [data("packs", packs), data("signals", signals), data("data_card", card)].join("\n"),
});
