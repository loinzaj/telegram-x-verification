/**
 * Secure admin website authentication (Phase 9).
 * Password and session secret live only in server environment variables.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_COOKIE = "x_admin_session";
export const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function isValidAdminPassword(
  provided: string,
  expected: string | undefined,
): boolean {
  return Boolean(expected && provided && safeEqual(provided, expected));
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createAdminSessionToken(
  secret: string,
  now: Date = new Date(),
): string {
  if (!secret) throw new Error("ADMIN_SESSION_SECRET is not configured.");
  const payload = Buffer.from(
    JSON.stringify({
      role: "admin",
      exp: Math.floor(now.getTime() / 1000) + ADMIN_SESSION_TTL_SECONDS,
    }),
  ).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function isValidAdminSessionToken(
  token: string | null | undefined,
  secret: string | undefined,
  now: Date = new Date(),
): boolean {
  if (!token || !secret) return false;
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !safeEqual(signature, sign(payload, secret))) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return (
      parsed.role === "admin" &&
      typeof parsed.exp === "number" &&
      parsed.exp > Math.floor(now.getTime() / 1000)
    );
  } catch {
    return false;
  }
}

export function adminSessionCookie(token: string): string {
  return `${ADMIN_SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${ADMIN_SESSION_TTL_SECONDS}`;
}

export function clearAdminSessionCookie(): string {
  return `${ADMIN_SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function isAdminRequestAuthorized(
  request: Request,
  secret: string | undefined = process.env.ADMIN_SESSION_SECRET,
): boolean {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${ADMIN_SESSION_COOKIE}=`));
  return isValidAdminSessionToken(
    match?.slice(ADMIN_SESSION_COOKIE.length + 1),
    secret,
  );
}
