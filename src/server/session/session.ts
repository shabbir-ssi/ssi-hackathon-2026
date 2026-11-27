import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { PasscodeError } from "@/lib/errors";

/**
 * Passcode cookie and visitor identity (spec §5.4). The cookie is `<expiry>.<hmac>` signed with
 * SESSION_SECRET. The visitor hash is HMAC(secret, first forwarded IP + UTC day), so quotas survive cleared
 * cookies and no IP address is ever stored.
 */
export const COOKIE = "tk_session";
export const SESSION_DAYS = 7;

const hmac = (secret: string, value: string) => createHmac("sha256", secret).update(value).digest("hex");

export function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function signSession(secret: string, now: Date): { value: string; maxAge: number } {
  const maxAge = SESSION_DAYS * 86_400;
  const expires = String(Math.floor(now.getTime() / 1000) + maxAge);
  return { value: `${expires}.${hmac(secret, expires)}`, maxAge };
}

export function validSession(secret: string, value: string | undefined, now: Date): boolean {
  const [expires, signature] = (value ?? "").split(".");
  if (!expires || !signature || !sameSecret(signature, hmac(secret, expires))) return false;
  return Number(expires) * 1000 > now.getTime();
}

export function cookieHeader(value: string, maxAge: number): string {
  return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function readCookie(request: Request, name = COOKIE): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  const pair = header.split(/;\s*/).find((p) => p.startsWith(`${name}=`));
  return pair?.slice(name.length + 1);
}

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** Daily visitor key for quotas; `scope` "hour" gives the hourly key used to count wrong passcodes. */
export function visitorHash(
  secret: string,
  request: Request,
  now: Date,
  scope: "day" | "hour" = "day",
): string {
  const period = scope === "day" ? now.toISOString().slice(0, 10) : now.toISOString().slice(0, 13);
  return hmac(secret, `${clientIp(request)}|${period}`);
}

/** Throws PasscodeError unless the request carries a valid, unexpired session cookie. */
export function requireSession(secret: string, request: Request, now: Date): void {
  if (!validSession(secret, readCookie(request), now)) throw new PasscodeError();
}
