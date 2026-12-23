import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { trustedClientSource } from "./client-source.ts";

export const APPLICATION_SUBMISSION_LIMIT = 5;
export const APPLICATION_ATTEMPT_LIMIT = 10;
export const APPLICATION_SUBMISSION_WINDOW_MS = 60_000;
export const APPLICATION_EMAIL_LIMIT = 5;
export const APPLICATION_EMAIL_WINDOW_MS = 10 * 60_000;
// Browser identities are free to request, so one trusted client address shares this
// verification email budget. Submissions with a delivered code do not spend it.
export const APPLICATION_SOURCE_EMAIL_LIMIT = 30;
export const APPLICATION_CLIENT_ID_COOKIE = "application_client_identity";
const APPLICATION_CLIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function signature(identity: string, secret: string) {
  return createHmac("sha256", secret).update(`application-client:v1:${identity}`).digest("hex");
}

export function issueApplicationClientIdentity(secret: string) {
  if (!secret) throw new Error("A signing secret is required to issue an application identity.");
  const identity = randomUUID();
  return `${identity}.${signature(identity, secret)}`;
}

export function verifyApplicationClientIdentity(value: string | null, secret: string) {
  if (!value || !secret) return null;
  const [identity, providedSignature, ...extra] = value.split(".");
  if (extra.length || !APPLICATION_CLIENT_ID_PATTERN.test(identity ?? "") || !/^[0-9a-f]{64}$/i.test(providedSignature ?? "")) return null;
  const expectedSignature = Buffer.from(signature(identity, secret), "hex");
  const actualSignature = Buffer.from(providedSignature, "hex");
  if (!timingSafeEqual(expectedSignature, actualSignature)) return null;
  return identity;
}

function applicationClientCookie(headers: Headers) {
  const prefix = `${APPLICATION_CLIENT_ID_COOKIE}=`;
  const cookie = headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  return cookie?.slice(prefix.length) ?? null;
}

export function applicationSubmissionClientKey(headers: Headers, secret: string) {
  const identity = verifyApplicationClientIdentity(applicationClientCookie(headers), secret);
  return identity ? createHmac("sha256", secret).update(`application-rate-limit:v1:${identity}`).digest("hex") : null;
}

export function applicationSourceKey(headers: Headers, secret: string) {
  const source = trustedClientSource(headers);
  return source && secret ? createHmac("sha256", secret).update(`application-source:v1:${source}`).digest("hex") : null;
}

export function applicationClientIdentitySetCookie(value: string, secure: boolean) {
  return `${APPLICATION_CLIENT_ID_COOKIE}=${value}; Path=/api; Max-Age=31536000; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function shouldAcceptApplicationSubmission(requestCount: number) {
  return requestCount <= APPLICATION_SUBMISSION_LIMIT;
}

export type RecordRequest = (
  clientKeyHash: string,
  requestLimit: number,
  windowMs: number,
  now: Date,
) => Promise<{ requestCount: number; windowStartedAt: Date }>;
export type RequestLimit = { accepted: boolean; retryAfterSeconds: number };
// Runs reserve in one transaction. Nothing it recorded is kept unless its result is accepted.
export type ReserveTogether = (reserve: (recordRequest: RecordRequest) => Promise<RequestLimit>) => Promise<RequestLimit>;

async function consume(recordRequest: RecordRequest, keyHash: string, requestLimit: number, windowMs: number, now = new Date()): Promise<RequestLimit> {
  const limit = await recordRequest(keyHash, requestLimit, windowMs, now);
  return {
    accepted: limit.requestCount <= requestLimit,
    retryAfterSeconds: Math.max(1, Math.ceil((limit.windowStartedAt.getTime() + windowMs - now.getTime()) / 1000)),
  };
}

export function createRecruitingRateLimiter(recordRequest: RecordRequest, reserveTogether: ReserveTogether) {
  function consumeRecruitingRequest(clientKeyHash: string, requestLimit: number, windowMs: number, now?: Date) {
    return consume(recordRequest, clientKeyHash, requestLimit, windowMs, now);
  }

  return {
    consumeRecruitingRequest,
    consumeApplicationAttempt(clientKeyHash: string) {
      const attemptKeyHash = createHash("sha256").update("application-attempt:v1:").update(clientKeyHash).digest("hex");
      return consumeRecruitingRequest(attemptKeyHash, APPLICATION_ATTEMPT_LIMIT, APPLICATION_SUBMISSION_WINDOW_MS);
    },
    // Separate budgets leave unrelated applicants able to apply. The browser is charged first, so one
    // browser over its own budget cannot spend its network's. The client address and recipient are then
    // reserved together: a denial by either sends no email, so it must not spend the other's budget.
    // Always reserve the address before the recipient; one lock order keeps concurrent requests from deadlocking.
    async consumeVerificationEmail(secret: string, clientKeyHash: string, sourceKeyHash: string | null, recipient: string) {
      const charge = (record: RecordRequest, kind: "browser" | "source" | "recipient", value: string, requestLimit: number) =>
        consume(record, createHmac("sha256", secret).update(`application-email-mail:v1:${kind}:${value}`).digest("hex"), requestLimit, APPLICATION_EMAIL_WINDOW_MS);

      const browser = await charge(recordRequest, "browser", clientKeyHash, APPLICATION_EMAIL_LIMIT);
      if (!browser.accepted) return browser;
      return reserveTogether(async (record) => {
        if (sourceKeyHash) {
          const source = await charge(record, "source", sourceKeyHash, APPLICATION_SOURCE_EMAIL_LIMIT);
          if (!source.accepted) return source;
        }
        return charge(record, "recipient", recipient, APPLICATION_EMAIL_LIMIT);
      });
    },
    consumeApplicationSubmission(clientKeyHash: string, now?: Date) {
      return consumeRecruitingRequest(clientKeyHash, APPLICATION_SUBMISSION_LIMIT, APPLICATION_SUBMISSION_WINDOW_MS, now);
    },
  };
}
