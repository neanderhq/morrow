import { createHmac, timingSafeEqual } from "node:crypto";

const lifetimeMs = 15 * 60_000;
type VerificationScope = { email: string; jobId: string; clientKey: string; secret: string };

function signature({ email, jobId, clientKey, secret }: VerificationScope, expiresAt: number) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["application-email:v1", email, jobId, clientKey, expiresAt]))
    .digest("base64url").slice(0, 22);
}

export async function submitWithVerifiedEmail(
  scope: VerificationScope,
  code: string,
  sendCode: (code: string) => Promise<boolean>,
  saveApplication: () => Promise<Response>,
  now = Date.now(),
) {
  if (!code) {
    const expiresAt = now + lifetimeMs;
    const sent = await sendCode(`${expiresAt}.${signature(scope, expiresAt)}`);
    return sent
      ? Response.json({ emailVerificationRequired: true }, { status: 202 })
      : Response.json({ error: "We could not send a verification code. Please try again." }, { status: 503 });
  }

  const match = /^(\d{13})\.([A-Za-z0-9_-]{22})$/.exec(code);
  if (match) {
    const expiresAt = Number(match[1]);
    if (expiresAt > now && expiresAt <= now + lifetimeMs &&
        timingSafeEqual(Buffer.from(match[2]), Buffer.from(signature(scope, expiresAt)))) {
      return saveApplication();
    }
  }
  return Response.json({ error: "Enter a valid verification code or request a new one." }, { status: 400 });
}
