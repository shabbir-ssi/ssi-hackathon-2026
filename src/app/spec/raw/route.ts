import { errorResponse } from "@/lib/errors";
import { readSpec } from "@/server/spec";

/** GET /spec/raw: the spec's Markdown as plain text (shown in the browser, or saved via the page's link). */
export const maxDuration = 10;

export async function GET(): Promise<Response> {
  try {
    return new Response(await readSpec(), {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
