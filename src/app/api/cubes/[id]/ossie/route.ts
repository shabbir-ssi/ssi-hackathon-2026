import { toOssieYaml } from "@/engine/export/ossie";
import { db } from "@/server/db/client";
import { getCube } from "@/server/db/queries/results";
import { loadDataset } from "@/server/db/queries/uploads";
import { handle, visitor } from "@/server/session/http";

/** GET /api/cubes/[id]/ossie: the cube as an Apache Ossie semantic model (YAML). */
export const maxDuration = 10;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle("cubes.ossie", async () => {
    visitor(request);
    const { id } = await params;
    const database = db();
    const cube = await getCube(database, id);
    const dataset = await loadDataset(database, cube.uploadId);
    const table = dataset.tables.find((t) => t.id === cube.definition.table);
    return new Response(toOssieYaml(cube.definition, table), {
      headers: {
        "Content-Type": "application/yaml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${cube.definition.table}-cube.yaml"`,
      },
    });
  });
}
