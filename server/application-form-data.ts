import { MAX_RESUME_BYTES } from "./resume-validation.ts";

// Allow room for form fields and multipart framing alongside a full-size resume.
export const MAX_APPLICATION_BYTES = MAX_RESUME_BYTES + 64 * 1024;

export function applicationRateLimitResponse(retryAfterSeconds: number) {
  return Response.json({ error: "Too many applications from this connection. Please wait before trying again." }, {
    status: 429,
    headers: { "Retry-After": String(retryAfterSeconds) },
  });
}

export async function readApplicationForm(
  request: Request,
  consumeAttempt: () => Promise<{ accepted: boolean; retryAfterSeconds: number }>,
): Promise<FormData | Response> {
  const attempt = await consumeAttempt();
  if (!attempt.accepted) return applicationRateLimitResponse(attempt.retryAfterSeconds);

  const invalidForm = () => Response.json({ error: "Complete the application form and try again." }, { status: 400 });
  const tooLarge = () => Response.json({ error: "The application exceeds the upload size limit." }, { status: 413 });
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
