import { and, eq, isNull, or, sql } from "drizzle-orm";
import { getDb } from "../../../../../server/db";
import { validEmail } from "../../../../../server/policy";
import { isUuid, normalizeApplicantEmail, validWebUrl } from "../../../../../server/recruiting";
import { MAX_RESUME_BYTES, validateResumeBytes } from "../../../../../server/resume-validation";
import { applicationStageHistory, applications, auditEvents, candidates, jobs, workspaces } from "../../../../../server/schema";
import { sameOrigin } from "../../../../../server/http";
import { consumeApplicationAttempt, consumeApplicationBudget, consumeApplicationSubmission, consumeApplicationUpload } from "../../../../../server/application-rate-limit";
import { createApplicationPost } from "../../../../../server/application-form-data";
import { verifyApplicationEmailCode } from "../../../../../server/application-email-code";

const response = (error: string, status: number) => Response.json({ error }, { status });
const resumeError = (error: string) => Response.json({ error, field: "resume" }, { status: 400 });
type ApplyResult = { ok: true } | { ok: false; error: string; status: 404 | 410 };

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
  // Only a page opened before codes were dropped still sends one. A wrong or old one never stops an application.
  const emailConfirmed = verifyApplicationEmailCode(process.env.BETTER_AUTH_SECRET ?? "", email, String(form.get("verificationCode") ?? "").trim());
  return { fullName, email, phone, portfolioUrl, coverNote, fileBytes, resumeName: file.name, resumeType: validation.type, emailConfirmed };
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
      const sent = { applicantName: fullName, phone: phone || null, portfolioUrl: portfolioUrl || null, coverNote: coverNote || null };
      const earlier = await tx.select({ id: applications.id, applicantName: applications.applicantName, phone: applications.phone, portfolioUrl: applications.portfolioUrl, coverNote: applications.coverNote,
        proved: sql<boolean>`${applications.emailConfirmed} is distinct from false`, sameResume: sql<boolean>`${applications.resumeData} is not distinct from ${fileBytes}` }).from(applications)
        .innerJoin(candidates, and(eq(applications.candidateId, candidates.id), eq(applications.workspaceId, candidates.workspaceId)))
        .where(and(eq(applications.workspaceId, job.workspaceId), eq(applications.jobId, jobId),
          or(eq(applications.applicantEmail, email), and(isNull(applications.applicantEmail), sql`lower(${candidates.email}) = ${email}`)))).orderBy(applications.createdAt);
      // An exact copy is a second press. Two confirmed ones are the same person. Everything else is kept, so nobody's application can take another's place.
      const existing = earlier.find((one) => (one.sameResume && Object.entries(sent).every(([key, value]) => one[key as keyof typeof sent] === value)) || (emailConfirmed && one.proved));
      if (existing) {
        await tx.insert(auditEvents).values({ workspaceId: job.workspaceId, actorUserId: null, action: "application.repeated", entityType: "application", entityId: existing.id, details: { jobId } });
        return { ok: true as const };
      }
      // Nobody has proved this address, so it never joins a person who is already here. Staff see that both may be the same.
      const [known] = emailConfirmed ? await tx.select({ id: candidates.id }).from(candidates)
        .innerJoin(applications, and(eq(applications.candidateId, candidates.id), eq(applications.workspaceId, candidates.workspaceId)))
        .where(and(eq(candidates.workspaceId, job.workspaceId), sql`lower(${candidates.email}) = ${email}`, sql`${applications.emailConfirmed} is distinct from false`))
        .orderBy(candidates.createdAt).limit(1) : [];
      const savedCandidate = known ?? (await tx.insert(candidates).values({ workspaceId: job.workspaceId, name: fullName, email }).returning({ id: candidates.id }))[0];
      const [savedApplication] = await tx.insert(applications).values({
        workspaceId: job.workspaceId,
        jobId,
        candidateId: savedCandidate.id,
        ...sent,
        applicantEmail: email,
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
      return { ok: true as const };
    });
    if (!application.ok) return response(application.error, application.status);
    // Always the same answer. Saying "already applied" would tell anyone who has applied.
    return Response.json({ received: true }, { status: 201 });
  } catch (error) {
    console.error("Unable to save application", error);
    return response("We could not save your application. Please try again.", 500);
  }
}

export const POST = createApplicationPost({
  loadJob,
  getClientSecret: () => process.env.BETTER_AUTH_SECRET ?? "",
  limiter: { consumeApplicationAttempt, consumeApplicationBudget, consumeApplicationSubmission, consumeApplicationUpload },
  validate: validateApplication,
  save: saveApplication,
});
