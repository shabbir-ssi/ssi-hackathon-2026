import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { errorResponse, UnauthorizedError } from "@/lib/errors";
import { log } from "@/lib/log";
import { db } from "@/server/db/client";
import { deleteExpired, keepAlive, releaseStaleReservations } from "@/server/db/queries/maintenance";

/** Daily job (vercel.json): keep the free database active, delete expired uploads, release stale reservations. */
export const maxDuration = 60;

function authorize(request: Request): void {
  // Read the request first, so Next treats the route as dynamic even when the secret is missing.
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${env("cron").CRON_SECRET}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UnauthorizedError();
}

export async function GET(request: Request): Promise<Response> {
  try {
    authorize(request);
    const database = db();
    const now = new Date();
    await keepAlive(database);
    const { deleted, kept } = await deleteExpired(database, now);
    const released = await releaseStaleReservations(database, now);
    log("info", "cron.daily", { deleted, kept, released });
    return Response.json({ deleted, kept });
  } catch (error) {
    log("warn", "cron.daily.failed", { code: error instanceof Error ? error.name : "unknown" });
    return errorResponse(error);
  }
}
