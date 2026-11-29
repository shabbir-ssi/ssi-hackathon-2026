/**
 * "Run a fresh audit" (spec §9 #107): asks the server for a new audit of the same stored upload (`fresh: true`,
 * so a finished audit is not reused). Pure helpers: what to send, and what to say when it fails.
 */
export const freshAuditBody = (uploadId: string) => ({ uploadId, fresh: true });

/** The run id from a successful reply, or null. */
export function freshRunId(body: unknown): string | null {
  const id = (body as { runId?: unknown } | null)?.runId;
  return typeof id === "string" && id.length > 0 ? id : null;
}

/** A plain message for a failed request: an expired file needs uploading again; otherwise the server's own words. */
export function freshAuditError(status: number, body: unknown): string {
  if (status === 404)
    return "This file has expired (uploads are kept for 72 hours). Upload it again to audit it.";
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  return typeof message === "string" && message.length > 0
    ? message
    : "A fresh audit could not be started. Try again in a moment.";
}
