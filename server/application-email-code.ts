import { createHmac, timingSafeEqual } from "node:crypto";

const lifetimeMs = 15 * 60_000;
type Scope = { jobId: string; email: string; clientKey: string };

function signature(secret: string, scope: Scope, expires: number) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["application-email:v1", scope.jobId, scope.email, scope.clientKey, expires]))
    .digest().subarray(0, 16).toString("base64url");
}

export function issueApplicationEmailCode(secret: string, scope: Scope, now = Date.now()) {
  const expires = now + lifetimeMs;
  return `${expires}.${signature(secret, scope, expires)}`;
}

export function verifyApplicationEmailCode(secret: string, scope: Scope, code: string, now = Date.now()) {
  const match = /^(\d{13})\.([A-Za-z0-9_-]{22})$/.exec(code);
  if (!secret || !match) return false;
  const expires = Number(match[1]);
  if (expires <= now || expires > now + lifetimeMs) return false;
  return timingSafeEqual(Buffer.from(match[2]), Buffer.from(signature(secret, scope, expires)));
}
