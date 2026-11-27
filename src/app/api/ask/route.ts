import { z } from "zod";
import { gatewayModels } from "@/server/ai/provider";
import { db } from "@/server/db/client";
import { handle, readBody, visitor } from "@/server/session/http";
import { answerQuestion } from "@/server/workflows/ask-context";

/**
 * POST /api/ask: answers a question about an upload or a sample. A repeated question (normalised) returns
 * the stored answer at no cost; otherwise the question passes code screening, then quota and budget, then
 * the two-key flow.
 */
// Agent calls may take up to 90 s (Haiku) or 120 s (Sonnet) with 20k-token replies, so allow Vercel's 300 s ceiling.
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
