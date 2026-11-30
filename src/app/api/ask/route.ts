import { z } from "zod";
import { gatewayModels } from "@/server/ai/provider";
import { db } from "@/server/db/client";
import { handle, readBody, visitor } from "@/server/session/http";
import { answerQuestion } from "@/server/workflows/ask-context";

/**
 * POST /api/ask: answers a question about an upload or a sample. A repeated question (normalised) returns
 * the stored answer at no cost; otherwise the question passes code's size check, then quota and budget, then
 * the one-key flow: the AI writes one SELECT and code runs it on every row.
 */
// Each agent call may take up to 300 s (owner, 2026-11-28), so allow Vercel's 300 s ceiling for the whole request.
export const maxDuration = 300;

const bodySchema = z
  .strictObject({
    uploadId: z.uuid().optional(),
    sampleId: z.string().max(40).optional(),
    question: z.string().min(1).max(500),
  })
  .refine((b) => Boolean(b.uploadId) !== Boolean(b.sampleId), "give exactly one of uploadId or sampleId");

export async function POST(request: Request): Promise<Response> {
  return handle("ask", async () => {
    const who = visitor(request);
    const body = await readBody(request, bodySchema, 4_000);
    return Response.json(
      await answerQuestion(db(), { ...body, visitor: who.visitor, now: who.now, models: gatewayModels }),
    );
  });
}
