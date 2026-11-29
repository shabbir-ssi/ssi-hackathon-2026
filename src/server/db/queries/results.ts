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

interface StoredCube {
  definition: CubeDefinition;
  cells: CubeCell[];
}

const cubeRow = async (uploadId: string, { definition, cells }: StoredCube) => ({
  uploadId,
  tableName: definition.table,
  definition,
  cellsGz: Buffer.from(await gzipJson(cells)),
  cellCount: cells.length,
});

export async function saveCube(
  database: Db,
  uploadId: string,
  definition: CubeDefinition,
  cells: CubeCell[],
): Promise<string> {
  const [row] = await database
    .insert(cubes)
    .values(await cubeRow(uploadId, { definition, cells }))
    .returning({ id: cubes.id });
  if (!row) throw new NotFoundError("cube");
  return row.id;
}

/**
 * Stores an audit's cube set as the upload's cubes, replacing any earlier set (a re-audit of the same file), in
 * one transaction. Each cube's name, subject and grain live in its `definition`, so no column was added.
 */
export async function replaceCubes(
  database: Db,
  uploadId: string,
  set: readonly StoredCube[],
): Promise<void> {
  const rows = await Promise.all(set.map((cube) => cubeRow(uploadId, cube)));
  await database.transaction(async (tx) => {
    await tx.delete(cubes).where(eq(cubes.uploadId, uploadId));
    if (rows.length > 0) await tx.insert(cubes).values(rows);
  });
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
