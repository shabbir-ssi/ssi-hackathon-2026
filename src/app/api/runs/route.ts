import { start } from "workflow/api";
import { z } from "zod";
import { PACK_IDS } from "@/packs/types";
import { CAPS } from "@/server/budget/run-budget";
import { db } from "@/server/db/client";
import { createRun, updateRun } from "@/server/db/queries/runs";
import { latestFinishedRun, loadDataset } from "@/server/db/queries/uploads";
import { admit, readmit } from "@/server/guards/quotas";
import { handle, readBody, visitor } from "@/server/session/http";
import { auditWorkflow } from "@/server/workflows/audit";
import { overrideDomain, primaryTable } from "@/server/workflows/domain";

/**
 * POST /api/runs: starts an audit. A finished audit of the same upload is returned as is (no cost) unless
 * `fresh` or a `domain` override is given. A chosen domain whose columns are missing is refused (422) before
 * anything is reserved. Otherwise the budget cap and a daily audit are taken, then the workflow starts.
 */
export const maxDuration = 30;

const bodySchema = z.strictObject({
  uploadId: z.uuid(),
  domain: z.enum(PACK_IDS).optional(),
  fresh: z.boolean().optional(),
});

export async function POST(request: Request): Promise<Response> {
  return handle("runs", async () => {
    const who = visitor(request);
    const body = await readBody(request, bodySchema, 2_000);
    const database = db();
    if (!body.fresh && !body.domain) {
      const previous = await latestFinishedRun(database, body.uploadId);
      if (previous) return Response.json({ runId: previous.id, reused: true });
    }
    const dataset = await loadDataset(database, body.uploadId);
    const table = primaryTable(dataset.tables);
    if (body.domain && table) overrideDomain(body.domain, table);
    const ticket = { visitor: who.visitor, kind: "audits" as const, capUsd: CAPS.audit, now: who.now };
    await admit(database, ticket);
    try {
      const runId = await createRun(database, body.uploadId, CAPS.audit, body.domain);
      const run = await start(auditWorkflow, [runId, body.domain]);
      await updateRun(database, runId, { workflowRunId: run.runId });
      return Response.json({ runId, reused: false });
    } catch (error) {
      await readmit(database, ticket);
      throw error;
    }
  });
}
