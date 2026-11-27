import { db } from "@/server/db/client";
import { listSteps, type RunEvent } from "@/server/db/queries/events";
import { getRun } from "@/server/db/queries/runs";
import { handle, visitor } from "@/server/session/http";

/**
 * GET /api/runs/[id]/stream: Server-Sent Events of the run's step events, read from the `steps` table (so
 * any instance can serve them and a reconnect resumes from `Last-Event-ID`). Ends when the run finishes.
 */
export const maxDuration = 300;

const POLL_MS = 1000;
const FINISHED = new Set(["done", "failed", "expired"]);
const sse = (event: RunEvent) => `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handle("runs.stream", async () => {
    visitor(request);
    const { id } = await params;
    const database = db();
    await getRun(database, id);
    let after = Number(request.headers.get("last-event-id") ?? -1);
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const rows = await listSteps(database, id, after);
        for (const row of rows) {
          const event = row.event as RunEvent;
          after = event.seq;
          controller.enqueue(encoder.encode(sse(event)));
        }
        if (FINISHED.has((await getRun(database, id)).status) && rows.length === 0) return controller.close();
        if (request.signal.aborted) return controller.close();
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  });
}
