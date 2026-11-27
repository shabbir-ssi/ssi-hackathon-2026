import { z } from "zod";
import { env } from "@/lib/env";
import { db } from "@/server/db/client";
import { recordPasscodeFailure } from "@/server/guards/quotas";
import { handle, readBody } from "@/server/session/http";
import { cookieHeader, sameSecret, signSession, visitorHash } from "@/server/session/session";

/** POST /api/session: checks the passcode and sets the signed session cookie (5 wrong tries an hour). */
export const maxDuration = 10;

const bodySchema = z.strictObject({ passcode: z.string().min(1).max(200) });

export async function POST(request: Request): Promise<Response> {
  return handle("session", async () => {
    const { passcode } = await readBody(request, bodySchema, 2_000);
    const { APP_PASSCODE, SESSION_SECRET } = env("session");
    const now = new Date();
    if (!sameSecret(passcode, APP_PASSCODE)) {
      await recordPasscodeFailure(db(), visitorHash(SESSION_SECRET, request, now, "hour"), now);
    }
    const { value, maxAge } = signSession(SESSION_SECRET, now);
    return Response.json({ ok: true }, { headers: { "Set-Cookie": cookieHeader(value, maxAge) } });
  });
}
