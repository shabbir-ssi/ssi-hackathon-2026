import { NotFoundError } from "@/lib/errors";
import { findingsCsv } from "@/engine/export/csv";
import { db } from "@/server/db/client";
import { getRun } from "@/server/db/queries/runs";
import { handle, visitor } from "@/server/session/http";
import type { AuditResult } from "@/server/workflows/audit";

/** GET /api/runs/[id]/export: the run's findings (proven and rejected) as formula-safe CSV. */
export const maxDuration = 10;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle("runs.export", async () => {
    visitor(request);
    const { id } = await params;
    const run = await getRun(db(), id);
    const report = run.report as AuditResult | null;
    if (run.status !== "done" || !report?.findings) throw new NotFoundError("finished audit");
    return new Response(findingsCsv(report.findings), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="two-key-findings-${id.slice(0, 8)}.csv"`,
      },
    });
  });
}
