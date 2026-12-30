import { createHmac, timingSafeEqual } from "node:crypto";

const lifetimeMs = 15 * 60_000;

function signature(secret: string, email: string, expires: number) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["application-email:v2", email, expires]))
    .digest().subarray(0, 16).toString("base64url");
}

// Nobody is sent a code any more. One that was sent before that change is still accepted while it lasts,
// so an application that was half finished keeps its confirmed address.
// The proof belongs to the mailbox. It can be used from any browser or opening
// even when the shared recipient budget prevents sending another email.
export function issueApplicationEmailCode(secret: string, email: string, now = Date.now()) {
  const expires = now + lifetimeMs;
  return `${expires}.${signature(secret, email, expires)}`;
}

export function verifyApplicationEmailCode(secret: string, email: string, code: string, now = Date.now()) {
  const match = /^(\d{13})\.([A-Za-z0-9_-]{22})$/.exec(code);
  if (!secret || !match) return false;
  const expires = Number(match[1]);
  if (expires <= now || expires > now + lifetimeMs) return false;
  return timingSafeEqual(Buffer.from(match[2]), Buffer.from(signature(secret, email, expires)));
}
