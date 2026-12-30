import { inArray, lt, sql } from "drizzle-orm";
import { getDb } from "./db";
import { applicationSubmissionLimits } from "./schema";
import { APPLICATION_SUBMISSION_WINDOW_MS, createRecruitingRateLimiter, type RecordRequest } from "./application-rate-limit-policy";

export { APPLICATION_SUBMISSION_LIMIT, APPLICATION_SUBMISSION_WINDOW_MS, applicationSubmissionClientKey, applicationClientIdentitySetCookie, issueApplicationClientIdentity, shouldAcceptApplicationSubmission, verifyApplicationClientIdentity } from "./application-rate-limit-policy";
let nextCleanupAt = 0;

export const { consumeApplicationAttempt, consumeApplicationBudget, consumeApplicationSubmission, consumeApplicationUpload, consumeRecruitingRequest } =
  createRecruitingRateLimiter(recordRecruitingRequest);

async function recordRecruitingRequest(...request: Parameters<RecordRequest>) {
  const limit = await recordRequest(getDb(), ...request);
  await removeExpiredLimits(request[3]);
  return limit;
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
  // Skip rows another request is counting on right now.
  await db.delete(applicationSubmissionLimits).where(inArray(
    applicationSubmissionLimits.clientKeyHash,
    db.select({ clientKeyHash: applicationSubmissionLimits.clientKeyHash }).from(applicationSubmissionLimits).where(lt(
      applicationSubmissionLimits.windowStartedAt,
      new Date(now.getTime() - APPLICATION_SUBMISSION_WINDOW_MS * 24),
    )).for("update", { skipLocked: true }),
  ));
}
