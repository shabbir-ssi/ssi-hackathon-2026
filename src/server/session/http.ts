import "server-only";
import type { z } from "zod";
import { env } from "@/lib/env";
import { errorResponse, TooLargeError, ValidationError } from "@/lib/errors";
import { log } from "@/lib/log";
import { parseSafeJson } from "@/engine/safety/json";
import { requireSession, visitorHash } from "./session";

/**
 * Shared Route Handler plumbing: every handler runs inside `handle` (errors become `{ error: { code,
 * message } }`), protected handlers call `visitor` (passcode cookie + visitor hash), and bodies go through
 * `readBody` (size cap, prototype-safe JSON, Zod).
 */
export const MAX_BODY_BYTES = 4_500_000;

export async function handle(name: string, fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "internal";
    log(code === "internal" ? "error" : "warn", `${name}.failed`, {
      code,
      message: code === "internal" && error instanceof Error ? error.message.slice(0, 200) : undefined,
    });
    return errorResponse(error);
  }
}

/** Checks the passcode cookie; returns the request time and the visitor's daily hash. */
export function visitor(request: Request): { now: Date; visitor: string } {
  const now = new Date();
  const { SESSION_SECRET } = env("session");
  requireSession(SESSION_SECRET, request, now);
  return { now, visitor: visitorHash(SESSION_SECRET, request, now) };
}

export async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = MAX_BODY_BYTES,
): Promise<T> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new TooLargeError("The request is larger than 4.5 MB.");
  const text = await request.text();
  if (text.length > maxBytes) throw new TooLargeError("The request is larger than 4.5 MB.");
  const parsed = schema.safeParse(text ? parseSafeJson(text) : {});
  if (!parsed.success)
    throw new ValidationError("The request is not valid.", {
      issues: parsed.error.issues.map((i) => i.path.join(".")),
    });
  return parsed.data;
}
