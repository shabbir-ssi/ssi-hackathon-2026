import { start } from "workflow/api";
import { z } from "zod";
import { CAPS } from "@/server/budget/run-budget";
import { db } from "@/server/db/client";
import { createRun, updateRun } from "@/server/db/queries/runs";
import { getUpload, latestFinishedRun } from "@/server/db/queries/uploads";
import { admit, readmit } from "@/server/guards/quotas";
import { handle, readBody, visitor } from "@/server/session/http";
import { auditWorkflow } from "@/server/workflows/audit";

/**
 * POST /api/runs: starts an audit. A finished audit of the same upload is returned as is (no cost) unless
 * `fresh` is given. Otherwise the budget cap and a daily audit are taken, then the workflow starts. There is no
 * domain field: the AI decides the domain and the audit never asks (AC-27); a body with one is refused (400).
 */
export const maxDuration = 30;

const bodySchema = z.strictObject({
  uploadId: z.uuid(),
  fresh: z.boolean().optional(),
});

export async function POST(request: Request): Promise<Response> {
  return handle("runs", async () => {
    const who = visitor(request);
    const body = await readBody(request, bodySchema, 2_000);
    const database = db();
    if (!body.fresh) {
      const previous = await latestFinishedRun(database, body.uploadId);
      if (previous) return Response.json({ runId: previous.id, reused: true });
    }
    // 404 for an unknown upload, before anything is reserved.
    await getUpload(database, body.uploadId);
    const ticket = { visitor: who.visitor, kind: "audits" as const, capUsd: CAPS.audit, now: who.now };
    await admit(database, ticket);
    try {
      const runId = await createRun(database, body.uploadId, CAPS.audit);
      const run = await start(auditWorkflow, [runId]);
      await updateRun(database, runId, { workflowRunId: run.runId });
      return Response.json({ runId, reused: false });
    } catch (error) {
      await readmit(database, ticket);
      throw error;
    }
  });
}
