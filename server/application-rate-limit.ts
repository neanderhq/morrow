import { inArray, lt, sql } from "drizzle-orm";
import { getDb } from "./db";
import { applicationSubmissionLimits } from "./schema";
import { APPLICATION_SUBMISSION_WINDOW_MS, createRecruitingRateLimiter, type RecordRequest, type RequestLimit, type ReserveTogether } from "./application-rate-limit-policy";

export { APPLICATION_SUBMISSION_LIMIT, APPLICATION_SUBMISSION_WINDOW_MS, applicationSubmissionClientKey, applicationClientIdentitySetCookie, issueApplicationClientIdentity, shouldAcceptApplicationSubmission, verifyApplicationClientIdentity } from "./application-rate-limit-policy";
let nextCleanupAt = 0;

export const { consumeApplicationAttempt, consumeApplicationSubmission, consumeRecruitingRequest, consumeVerificationEmail } =
  createRecruitingRateLimiter(recordRecruitingRequest, reserveRecruitingRequests);

class ReservationDenied extends Error {
  readonly limit: RequestLimit;
  constructor(limit: RequestLimit) {
    super("Reservation denied");
    this.limit = limit;
  }
}

async function recordRecruitingRequest(...request: Parameters<RecordRequest>) {
  const limit = await recordRequest(getDb(), ...request);
  await removeExpiredLimits(request[3]);
  return limit;
}

async function reserveRecruitingRequests(reserve: Parameters<ReserveTogether>[0]) {
  try {
    return await getDb().transaction(async (tx) => {
      const limit = await reserve((...request) => recordRequest(tx, ...request));
      // Throwing is what rolls the transaction back.
      if (!limit.accepted) throw new ReservationDenied(limit);
      return limit;
    });
  } catch (error) {
    if (error instanceof ReservationDenied) return error.limit;
    throw error;
  }
}

async function recordRequest(
  db: Pick<ReturnType<typeof getDb>, "insert">,
  ...[clientKeyHash, requestLimit, windowMs, now]: Parameters<RecordRequest>
) {
  const resetBefore = new Date(now.getTime() - windowMs);
  const [limit] = await db.insert(applicationSubmissionLimits).values({
    clientKeyHash,
    windowStartedAt: now,
    requestCount: 1,
  }).onConflictDoUpdate({
    target: applicationSubmissionLimits.clientKeyHash,
    set: {
      windowStartedAt: sql`case when ${applicationSubmissionLimits.windowStartedAt} <= ${resetBefore} then ${now} else ${applicationSubmissionLimits.windowStartedAt} end`,
      requestCount: sql`case when ${applicationSubmissionLimits.windowStartedAt} <= ${resetBefore} then 1 else least(${applicationSubmissionLimits.requestCount} + 1, ${requestLimit + 1}) end`,
    },
  }).returning({ requestCount: applicationSubmissionLimits.requestCount, windowStartedAt: applicationSubmissionLimits.windowStartedAt });
  return limit;
}

async function removeExpiredLimits(now: Date) {
  if (now.getTime() < nextCleanupAt) return;
  nextCleanupAt = now.getTime() + APPLICATION_SUBMISSION_WINDOW_MS * 5;
  const db = getDb();
  // Skip rows a reservation holds; waiting for one while holding another could deadlock with it.
  await db.delete(applicationSubmissionLimits).where(inArray(
    applicationSubmissionLimits.clientKeyHash,
    db.select({ clientKeyHash: applicationSubmissionLimits.clientKeyHash }).from(applicationSubmissionLimits).where(lt(
      applicationSubmissionLimits.windowStartedAt,
      new Date(now.getTime() - APPLICATION_SUBMISSION_WINDOW_MS * 24),
    )).for("update", { skipLocked: true }),
  ));
}
