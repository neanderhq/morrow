import { randomUUID } from "node:crypto";
import { and, eq, or, sql } from "drizzle-orm";
import { getDb } from "../../../../../server/db";
import { validEmail } from "../../../../../server/policy";
import { candidateProfileName, isUuid, normalizeApplicantEmail, validWebUrl } from "../../../../../server/recruiting";
import { MAX_RESUME_BYTES, validateResumeBytes } from "../../../../../server/resume-validation";
import { applicationStageHistory, applications, auditEvents, candidates, jobs, workspaces } from "../../../../../server/schema";
import { sameOrigin } from "../../../../../server/http";
import { consumeApplicationAttempt, consumeApplicationSubmission, consumeVerificationEmail } from "../../../../../server/application-rate-limit";
import { applicationRateLimitResponse, createApplicationPost } from "../../../../../server/application-form-data";
import { issueApplicationEmailCode, verifyApplicationEmailCode } from "../../../../../server/application-email-code";
import { emailConfig, sendManagedEmail } from "../../../../../server/rejection-provider";

const response = (error: string, status: number) => Response.json({ error }, { status });
const resumeError = (error: string) => Response.json({ error, field: "resume" }, { status: 400 });
type ApplyResult = { ok: true; id: string } | { ok: false; error: string; status: 404 | 409 | 410 };

async function loadJob(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return response("Request origin was not accepted.", 403);
  const { id: jobId } = await context.params;
  if (!isUuid(jobId)) return response("Job not found.", 404);
  const db = getDb();
  const [job] = await db.select({ id: jobs.id, workspaceId: jobs.workspaceId, state: jobs.state, title: jobs.title })
    .from(jobs).innerJoin(workspaces, eq(jobs.workspaceId, workspaces.id))
    .where(and(eq(jobs.id, jobId), eq(workspaces.singletonKey, "primary"))).limit(1);
  if (!job) return response("Job not found.", 404);
  if (job.state === "closed") return response("This job is no longer accepting applications.", 410);
  if (job.state !== "published") return response("This job is not accepting applications.", 404);
  return { db, job, jobId };
}

async function validateApplication(form: FormData) {
  const fullName = String(form.get("fullName") ?? "").trim();
  const email = normalizeApplicantEmail(String(form.get("email") ?? ""));
  const phone = String(form.get("phone") ?? "").trim();
  const portfolioUrl = String(form.get("portfolioUrl") ?? "").trim();
  const coverNote = String(form.get("coverNote") ?? "").trim();
  const file = form.get("resume");
  if (fullName.length < 2 || fullName.length > 200) return response("Enter your full name (2–200 characters).", 400);
  if (!validEmail(email)) return response("Enter a valid email address.", 400);
  if (phone.length > 50) return response("Phone number must be 50 characters or fewer.", 400);
  if (!validWebUrl(portfolioUrl)) return response("Enter a valid LinkedIn or portfolio link starting with http:// or https://.", 400);
  if (coverNote.length > 2000) return response("Cover note must be 2,000 characters or fewer.", 400);
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") return resumeError("Choose a PDF or DOCX résumé file.");
  if (file.size === 0) return resumeError("This file is empty. Choose your résumé again.");
  if (file.size > MAX_RESUME_BYTES) return resumeError("Your résumé must be 5 MB or smaller.");
  const fileBytes = Buffer.from(await file.arrayBuffer());
  const validation = validateResumeBytes(fileBytes);
  if (!validation.ok) return resumeError(validation.error);
  const verificationCode = String(form.get("verificationCode") ?? "").trim();
  // Without email nobody can receive a code, so the address stays unconfirmed.
  const emailConfirmed = Boolean(emailConfig());
  return { fullName, email, phone, portfolioUrl, coverNote, fileBytes, resumeName: file.name, resumeType: validation.type, verificationCode, emailConfirmed };
}

async function saveApplication(
  { db, job, jobId }: Exclude<Awaited<ReturnType<typeof loadJob>>, Response>,
  { fullName, email, phone, portfolioUrl, coverNote, fileBytes, resumeName, resumeType, emailConfirmed }: Exclude<Awaited<ReturnType<typeof validateApplication>>, Response>,
) {
  try {
    const application: ApplyResult = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${jobId}))`);
      const [currentJob] = await tx.select({ workspaceId: jobs.workspaceId, state: jobs.state, title: jobs.title })
        .from(jobs).where(and(eq(jobs.id, jobId), eq(jobs.workspaceId, job.workspaceId))).limit(1);
      if (!currentJob || currentJob.state === "draft") return { ok: false as const, error: "This job is not accepting applications.", status: 404 as const };
      if (currentJob.state === "closed") return { ok: false as const, error: "This job is no longer accepting applications.", status: 410 as const };
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${job.workspaceId}), hashtext(${email}))`);
      const [candidate] = await tx.select({ id: candidates.id, name: candidates.name }).from(candidates)
        .where(and(eq(candidates.workspaceId, job.workspaceId), sql`lower(${candidates.email}) = ${email}`)).limit(1);
      const duplicateConditions = [eq(applications.applicantEmail, email)];
      if (candidate) duplicateConditions.push(eq(applications.candidateId, candidate.id));
      const [existing] = await tx.select({ id: applications.id }).from(applications)
        .where(and(eq(applications.workspaceId, job.workspaceId), eq(applications.jobId, jobId), or(...duplicateConditions))).limit(1);
      if (existing) return { ok: false as const, error: "You’ve already applied for this job with that email address.", status: 409 as const };
      const candidateName = candidateProfileName(candidate?.name ?? null, fullName);
      const savedCandidate = candidate ?? (await tx.insert(candidates).values({
        workspaceId: job.workspaceId, name: candidateName, email,
      }).returning({ id: candidates.id }))[0];
      const [savedApplication] = await tx.insert(applications).values({
        workspaceId: job.workspaceId,
        jobId,
        candidateId: savedCandidate.id,
        applicantName: fullName,
        applicantEmail: email,
        phone: phone || null,
        portfolioUrl: portfolioUrl || null,
        coverNote: coverNote || null,
        resumeData: fileBytes,
        resumeName,
        resumeType,
        emailConfirmed,
      }).returning({ id: applications.id });
      await tx.insert(applicationStageHistory).values({
        workspaceId: job.workspaceId,
        applicationId: savedApplication.id,
        fromStage: null,
        toStage: "applied",
        actorUserId: null,
      });
      await tx.insert(auditEvents).values({
        workspaceId: job.workspaceId, actorUserId: null, action: "application.received", entityType: "application", entityId: savedApplication.id,
        details: { jobId, jobTitle: currentJob.title, applicantName: fullName, applicantEmail: email },
      });
      return { ok: true as const, id: savedApplication.id };
    });
    // Without a confirmed address, saying "already applied" would tell anyone who has applied.
    if (!emailConfirmed && (application.ok || application.status === 409)) return Response.json({ received: true }, { status: 201 });
    if (!application.ok) return response(application.error, application.status);
    return Response.json({ applicationId: application.id }, { status: 201 });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      if (!emailConfirmed) return Response.json({ received: true }, { status: 201 });
      return response("You’ve already applied for this job with that email address.", 409);
    }
    console.error("Unable to save application", error);
    return response("We could not save your application. Please try again.", 500);
  }
}

export const POST = createApplicationPost({
  loadJob,
  getClientSecret: () => process.env.BETTER_AUTH_SECRET ?? "",
  limiter: { consumeApplicationAttempt, consumeApplicationSubmission },
  validate: validateApplication,
  async verify(_job, { email, verificationCode, emailConfirmed }, clientKey, secret, sourceKey) {
    const config = emailConfig();
    if (!config || !emailConfirmed) {
      // The same budgets that limit codes per browser, network and address limit applications here.
      const limit = await consumeVerificationEmail(secret, clientKey, sourceKey, email);
      return limit.accepted ? undefined : applicationRateLimitResponse(limit.retryAfterSeconds);
    }
    if (verificationCode) {
      if (verifyApplicationEmailCode(secret, email, verificationCode)) return;
      return response("Enter a valid verification code for this email address or request a new one.", 400);
    }

    const limit = await consumeVerificationEmail(secret, clientKey, sourceKey, email);
    if (!limit.accepted) return applicationRateLimitResponse(limit.retryAfterSeconds);

    const code = issueApplicationEmailCode(secret, email);
    const sent = await sendManagedEmail(config, {
      sender: config.from, recipient: email, subject: "Verify your application email",
      body: `Enter this code in your application form: ${code}\n\nThe code expires in 15 minutes. If you did not request it, you can ignore this email.`,
      htmlBody: null,
    }, { Name: "MorrowApplicationVerification", Value: randomUUID() });
    if (sent.status !== "accepted") return response("Email verification is temporarily unavailable. Please try again.", 503);
    return Response.json({ verificationRequired: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
  },
  save: saveApplication,
});
