import { applicationSourceKey, applicationSubmissionClientKey, type createRecruitingRateLimiter } from "./application-rate-limit-policy.ts";
import { MAX_RESUME_BYTES } from "./resume-validation.ts";

// Allow room for form fields and multipart framing alongside a full-size resume.
export const MAX_APPLICATION_BYTES = MAX_RESUME_BYTES + 64 * 1024;

export function applicationRateLimitResponse(retryAfterSeconds: number) {
  return Response.json({ error: "Too many applications from this connection. Please wait before trying again." }, {
    status: 429,
    headers: { "Retry-After": String(retryAfterSeconds) },
  });
}

type ApplicationContext = { params: Promise<{ id: string }> };
type ApplicationLimiter = Pick<ReturnType<typeof createRecruitingRateLimiter>, "consumeApplicationAttempt" | "consumeApplicationSubmission">;

export function createApplicationPost<Job, Submission>({
  loadJob,
  getClientSecret,
  limiter,
  validate,
  verify,
  save,
}: {
  loadJob: (request: Request, context: ApplicationContext) => Promise<Job | Response>;
  getClientSecret: () => string;
  limiter: ApplicationLimiter;
  validate: (form: FormData) => Promise<Submission | Response>;
  verify: (job: Job, submission: Submission, clientKey: string, secret: string) => Promise<Response | undefined>;
  save: (job: Job, submission: Submission) => Promise<Response>;
}) {
  return async (request: Request, context: ApplicationContext) => {
    const job = await loadJob(request, context);
    if (job instanceof Response) return job;

    const secret = getClientSecret();
    const clientKey = applicationSubmissionClientKey(request.headers, secret);
    if (!clientKey) return Response.json({ error: "Please refresh the application form and try again." }, { status: 403 });

    // Every verification email request and submission is an attempt, so a fresh browser
    // identity does not reset the trusted client address's budget.
    const sourceKey = applicationSourceKey(request.headers, secret);
    const form = await readApplicationForm(request, () => limiter.consumeApplicationAttempt(clientKey, sourceKey));
    if (form instanceof Response) return form;
    const submission = await validate(form);
    if (submission instanceof Response) return submission;
    const verification = await verify(job, submission, clientKey, secret);
    if (verification) return verification;

    const limit = await limiter.consumeApplicationSubmission(clientKey);
    if (!limit.accepted) return applicationRateLimitResponse(limit.retryAfterSeconds);
    return save(job, submission);
  };
}

export async function readApplicationForm(
  request: Request,
  consumeAttempt: () => Promise<{ accepted: boolean; retryAfterSeconds: number }>,
): Promise<FormData | Response> {
  const attempt = await consumeAttempt();
  if (!attempt.accepted) return applicationRateLimitResponse(attempt.retryAfterSeconds);

  const invalidForm = () => Response.json({ error: "Complete the application form and try again." }, { status: 400 });
  const tooLarge = () => Response.json({ error: "Resume must be 5 MB or smaller.", field: "resume" }, { status: 413 });
  const { body, headers } = request;
  if (!body) return invalidForm();

  const declaredLength = headers.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > MAX_APPLICATION_BYTES) {
    void body.cancel().catch(() => {});
    return tooLarge();
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_APPLICATION_BYTES) {
        void reader.cancel().catch(() => {});
        return tooLarge();
      }
      chunks.push(value);
    }
    const contentType = headers.get("content-type");
    return await new Response(Buffer.concat(chunks, size), {
      headers: contentType ? { "Content-Type": contentType } : undefined,
    }).formData();
  } catch {
    return invalidForm();
  } finally {
    reader.releaseLock();
  }
}
