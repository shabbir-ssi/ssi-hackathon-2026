import { z } from "zod";
import { FORMATS, PHYSICAL_TYPES, SEMANTIC_TYPES, type Dataset } from "./types";

/**
 * Server-side re-validation of a dataset built in the browser (never trust the client). Only what the CSV
 * parser produces is accepted: line provenance and no formulas (spec §9 #36).
 */
const cell = z.union([z.string().max(10_000), z.number(), z.boolean(), z.null()]);

const column = z.strictObject({
  id: z.string().min(1).max(200),
  header: z.string().max(500),
  physical: z.enum(PHYSICAL_TYPES),
  semantic: z.enum(SEMANTIC_TYPES).optional(),
  masked: z.boolean().optional(),
  specialCategory: z.boolean().optional(),
});

const locator = z.strictObject({ kind: z.literal("line"), headerLine: z.int().nonnegative() });

const table = z
  .strictObject({
    id: z.string().min(1).max(200),
    origin: z.string().max(500),
    rows: z.int().nonnegative(),
    parentTable: z.string().max(200).optional(),
    columns: z.array(column),
    values: z.array(z.array(cell)),
    locator,
    parentRows: z.array(z.int().nonnegative()).optional(),
  })
  .refine((t) => t.values.length === t.columns.length, "values must have one array per column")
  .refine((t) => t.values.every((v) => v.length === t.rows), "every column must have `rows` values");

export const datasetSchema = z.strictObject({
  sha256: z.string().regex(/^[0-9a-f]{64}$|^$/),
  format: z.enum(FORMATS),
  tables: z.array(table).min(1),
}) satisfies z.ZodType<Dataset>;
