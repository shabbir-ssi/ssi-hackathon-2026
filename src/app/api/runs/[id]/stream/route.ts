import { db } from "@/server/db/client";
import { listSteps } from "@/server/db/queries/events";
import { getRun } from "@/server/db/queries/runs";
import { handle, visitor } from "@/server/session/http";
import { eventStream } from "@/server/stream/event-stream";
import { streamEvent } from "@/server/stream/step-event";

/**
 * GET /api/runs/[id]/stream: Server-Sent Events of the run's step events (with each model call's usage and a
 * capped preview of its validated output, step-event.ts), read from the `steps` table so any instance can
 * serve them and a reconnect resumes from `Last-Event-ID`.
 * Ends when the run finishes, or after ~50 s (event-stream.ts), well inside the function limit below; the
 * browser then reconnects within a second and carries on.
 */
export const maxDuration = 60;

const FINISHED = new Set(["done", "needs_domain", "failed", "expired"]);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle("runs.stream", async () => {
    visitor(request);
    const { id } = await params;
    const database = db();
    await getRun(database, id);
    const resume = Number(request.headers.get("last-event-id") || -1);
    const stream = eventStream(
      {
        after: async (after) => (await listSteps(database, id, after)).map(streamEvent),
        finished: async () => FINISHED.has((await getRun(database, id)).status),
        signal: request.signal,
      },
      Number.isFinite(resume) ? resume : -1,
    );
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  });
}
