import "server-only";
import { eq } from "drizzle-orm";
import { NotFoundError } from "@/lib/errors";
import { gunzipJson, gzipJson } from "@/engine/dataset/codec";
import type { CubeCell } from "@/engine/cube/build";
import type { CubeDefinition } from "@/engine/cube/definition";
import type { Db } from "../client";
import { cubes, findings } from "../schema";

/** Findings and cubes produced by an audit. */
export interface FindingRow {
  kind: string;
  tool: string;
  severity: string;
  status: "proven" | "rejected";
  reason?: string | null;
  evidence: unknown;
  provenance: unknown;
}

export async function saveFindings(database: Db, runId: string, rows: FindingRow[]): Promise<void> {
  if (rows.length === 0) return;
  await database.insert(findings).values(rows.map((r) => ({ ...r, reason: r.reason ?? null, runId })));
}

export async function listFindings(database: Db, runId: string) {
  return database.select().from(findings).where(eq(findings.runId, runId));
}

export async function saveCube(
  database: Db,
  uploadId: string,
  definition: CubeDefinition,
  cells: CubeCell[],
): Promise<string> {
  const [row] = await database
    .insert(cubes)
    .values({
      uploadId,
      tableName: definition.table,
      definition,
      cellsGz: Buffer.from(await gzipJson(cells)),
      cellCount: cells.length,
    })
    .returning({ id: cubes.id });
  if (!row) throw new NotFoundError("cube");
  return row.id;
}

export async function getCube(database: Db, id: string) {
  const [row] = await database.select().from(cubes).where(eq(cubes.id, id));
  if (!row) throw new NotFoundError("cube");
  return { ...row, definition: row.definition as CubeDefinition };
}

export async function listCubes(database: Db, uploadId: string) {
  const rows = await database.select().from(cubes).where(eq(cubes.uploadId, uploadId));
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      definition: r.definition as CubeDefinition,
      cells: (await gunzipJson(new Uint8Array(r.cellsGz))) as CubeCell[],
    })),
  );
}
