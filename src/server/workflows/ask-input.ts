import "server-only";
import type { Dataset } from "@/engine/dataset/types";
import { buildDataCard, maskedSamples } from "@/engine/profile/card";
import type { ColumnProfile } from "@/engine/profile/column";
import { buildFactSheet } from "@/engine/profile/fact-sheet";
import type { SqlKeyInput } from "../agents/sql-key";
import { sqlType } from "../sql/sandbox";

/** Sample values per column the Ask key sees, masked for personal columns and none for special ones. */
const SAMPLES = 5;

/**
 * What the Ask key knows of the file (spec §5.3): every column with its SQL name, header, type and a few
 * masked sample values, plus the data card. Built by code from the fact sheet; no raw rows go to the model.
 */
export async function describeFile(
  dataset: Dataset,
): Promise<{ tables: SqlKeyInput["tables"]; card: string }> {
  const sheet = await buildFactSheet(dataset);
  const profiles = new Map<string, ColumnProfile>(
    sheet.tables.flatMap((t) => t.columns.map((c) => [`${t.table}|${c.column}`, c] as const)),
  );
  const tables = dataset.tables.map((t) => ({
    table: t.id,
    rows: t.rows,
    columns: t.columns.map((c, i) => {
      const profile = profiles.get(`${t.id}|${c.id}`);
      return {
        name: c.id,
        header: c.header,
        type: sqlType(c.physical),
        samples: profile ? maskedSamples(t.values[i] ?? [], profile, SAMPLES) : [],
      };
    }),
  }));
  return { tables, card: buildDataCard(sheet).text };
}
