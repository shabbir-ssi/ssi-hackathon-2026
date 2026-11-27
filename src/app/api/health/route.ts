/** Liveness check for the smoke test and the Playwright web server. */
export const maxDuration = 10;

export function GET(): Response {
  return Response.json({ ok: true });
}
