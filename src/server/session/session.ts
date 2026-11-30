import "server-only";
import { createHmac } from "node:crypto";

/**
 * Visitor identity for quotas (spec §5.4, amended in §9 #9: there is no passcode or sign-in; anyone may upload
 * and audit, within the quotas and spend caps). The visitor hash is HMAC(SESSION_SECRET, first forwarded IP + UTC
 * day), so quotas need no cookie and no IP address is ever stored.
 */
const hmac = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("hex");

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** Daily visitor key for quotas. */
export function visitorHash(secret: string, request: Request, now: Date): string {
  return hmac(secret, `${clientIp(request)}|${now.toISOString().slice(0, 10)}`);
}
