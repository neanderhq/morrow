import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { applicationStageBadgeLabel, formatStableDateTime } from "../server/application-display.ts";
import { dashboardContent } from "../server/dashboard-content.ts";
import { resetCompletionFeedback } from "../server/reset-feedback.ts";
import { canManageStaff, isHiringManagerAssignment, requiresHiringManagerReassignment } from "../server/policy.ts";
import { createActionToken, decryptActionToken, encryptActionToken, hashActionToken, invitationLinksForAdmin } from "../server/security.ts";
import { invalidLoginResponse, INVALID_LOGIN_MESSAGE } from "../server/auth-feedback.ts";
import { nextJobReopenState, nextJobState } from "../server/job-lifecycle.ts";
import { applicationStageConfirmation, noteDeletionConfirmation, staffRoleChangeConfirmation } from "../server/confirmations.ts";
import { candidateProfileName, parseCandidateSearch } from "../server/recruiting-validation.ts";
import { APPLICATION_ATTEMPT_LIMIT, APPLICATION_CLIENT_ID_COOKIE, APPLICATION_SUBMISSION_LIMIT, APPLICATION_SUBMISSION_WINDOW_MS, applicationSubmissionClientKey, createRecruitingRateLimiter, issueApplicationClientIdentity, shouldAcceptApplicationSubmission, verifyApplicationClientIdentity } from "../server/application-rate-limit-policy.ts";
import { MAX_APPLICATION_BYTES, applicationRateLimitResponse, createApplicationPost, readApplicationForm } from "../server/application-form-data.ts";
import { MAX_RESUME_BYTES } from "../server/resume-validation.ts";
import { submitWithVerifiedEmail } from "../server/application-email-verification.ts";

test("invitation tokens remain hash-looked-up and can be recovered only from authenticated ciphertext", () => {
  const previousSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = "focused-regression-test-secret";
  try {
    const token = createActionToken();
    const encrypted = encryptActionToken(token);
    assert.notEqual(encrypted, token);
    assert.equal(decryptActionToken(encrypted), token);
    assert.equal(hashActionToken(token), createHash("sha256").update(token).digest("hex"));
    assert.equal(hashActionToken(token).length, 64);
    assert.notEqual(encryptActionToken(token), encrypted);
    const secondToken = createActionToken();
    const invitations = invitationLinksForAdmin([
      { id: "first", encryptedToken: encrypted },
      { id: "second", encryptedToken: encryptActionToken(secondToken) },
      { id: "legacy", encryptedToken: null },
    ], "https://recruiting.example");
    assert.equal(invitations.length, 3);
    assert.equal(invitations[0].inviteUrl, `https://recruiting.example/invite/${token}`);
    assert.equal(invitations[1].inviteUrl, `https://recruiting.example/invite/${secondToken}`);
    assert.equal(invitations[2].inviteUrl, null);
    assert.equal("encryptedToken" in invitations[0], false);
    assert.equal(canManageStaff("admin"), true);
    assert.equal(canManageStaff("recruiter"), false);
  } finally {
    if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = previousSecret;
  }
});

test("tampered invitation ciphertext is rejected", () => {
  const previousSecret = process.env.BETTER_AUTH_SECRET;
  process.env.BETTER_AUTH_SECRET = "focused-regression-test-secret";
  try {
    const [iv, tag, payload] = encryptActionToken("single-use-token").split(".");
    const tampered = `${iv}.${tag}.${payload?.[0] === "A" ? "B" : "A"}${payload?.slice(1)}`;
    assert.throws(() => decryptActionToken(tampered));
  } finally {
    if (previousSecret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = previousSecret;
  }
});

test("role-specific dashboard content keeps Admin-only tasks off Recruiter dashboards", () => {
  const recruiter = dashboardContent("recruiter", { jobCount: 2, staffCount: 8 });
  const recruiterText = JSON.stringify(recruiter);
  assert.equal(recruiter.roleLabel, "Recruiter workspace");
  assert.equal(recruiter.tasks.some((task) => task.href === "/staff"), false);
  assert.equal(recruiterText.includes("Build your team"), false);
  assert.equal(recruiterText.includes("Pending invitations"), false);
  assert.equal(recruiterText.includes("Invite teammate"), false);
  assert.equal(recruiter.tasks.some((task) => task.href === "/applications"), true);
  assert.equal(dashboardContent("admin", { jobCount: 0, staffCount: 1 }).tasks.some((task) => task.title === "Build your team"), true);
  for (const role of ["hiring_manager", "interviewer"] as const) {
    const content = dashboardContent(role, { jobCount: 1, staffCount: 1 });
    assert.equal(content.tasks.some((task) => task.href === "/jobs"), true);
    assert.equal(content.tasks.some((task) => task.href === "/applications"), true);
    assert.equal(content.tasks.some((task) => task.href === "/profile"), true);
  }
});

test("password reset confirmation remains successful when logout fails, with a separate warning", () => {
  assert.deepEqual(resetCompletionFeedback(true), {
    confirmation: "Password updated. Sign in using your new password.",
    logoutWarning: null,
  });
  const logoutFailure = resetCompletionFeedback(false);
  assert.equal(logoutFailure.confirmation, "Password updated. Sign in using your new password.");
  assert.match(logoutFailure.logoutWarning ?? "", /current session could not be ended/);
});

test("application detail only shows known stages and formats every displayed date in UTC", () => {
  assert.equal(applicationStageBadgeLabel("screening"), "screening");
  assert.equal(applicationStageBadgeLabel("error"), null);
  const timestamp = "2025-01-02T03:04:00.000Z";
  const expected = "Jan 2, 2025, 3:04 AM UTC";
  assert.equal(formatStableDateTime(timestamp), expected);
  assert.equal(formatStableDateTime(new Date(timestamp)), expected);
  assert.equal(formatStableDateTime(new Date(timestamp)), formatStableDateTime(timestamp));
});

test("changing a Hiring Manager's role is blocked until assigned jobs are reassigned and warns first", () => {
  assert.equal(requiresHiringManagerReassignment("hiring_manager", "interviewer", 2), true);
  assert.equal(requiresHiringManagerReassignment("hiring_manager", "hiring_manager", 2), false);
  assert.equal(requiresHiringManagerReassignment("interviewer", "recruiter", 2), false);
  assert.equal(isHiringManagerAssignment("hiring_manager", "manager-1", "manager-1"), true);
  assert.equal(isHiringManagerAssignment("interviewer", "manager-1", "manager-1"), false);
  assert.match(staffRoleChangeConfirmation("Alex", "hiring_manager", "interviewer") ?? "", /Reassign this person's jobs/);
  assert.match(staffRoleChangeConfirmation("Alex", "recruiter", "interviewer") ?? "", /Change Alex's role to Interviewer/);
});

test("job reopen restores Draft or Published instead of publishing every closed job", () => {
  assert.equal(nextJobState("draft", "close", null), "closed");
  assert.equal(nextJobReopenState("draft", "close"), "draft");
  assert.equal(nextJobState("closed", "reopen", "draft"), "draft");
  assert.equal(nextJobState("published", "close", null), "closed");
  assert.equal(nextJobState("closed", "reopen", "published"), "published");
  assert.equal(nextJobState("published", "publish", null), null);
});

test("existing candidates keep their original profile name while a new application has its own name", () => {
  assert.equal(candidateProfileName("Original Candidate", "Different Submitted Name"), "Original Candidate");
  assert.equal(candidateProfileName(null, "New Candidate"), "New Candidate");
});

test("application email verification precedes candidate attachment and duplicate checks", async () => {
  const existingEmail = "existing@candidate.test";
  const newEmail = "new@candidate.test";
  const existingCandidate = { name: "Existing Candidate", email: existingEmail };
  const candidates = new Map([[existingEmail, existingCandidate]]);
  const applications = new Set([existingEmail]);
  const mailbox = new Map<string, string>();
  const now = Date.UTC(2026, 0, 1);
  const secret = createActionToken();
  let saveAttempts = 0;

  function submit(email: string, clientKey: string, code = "", time = now) {
    return submitWithVerifiedEmail(
      { email, jobId: "fixture-job", clientKey, secret },
      code,
      async (sentCode) => {
        mailbox.set(email, sentCode);
        return true;
      },
      async () => {
        saveAttempts += 1;
        if (applications.has(email)) return new Response(null, { status: 409 });
        candidates.set(email, candidates.get(email) ?? { name: "New Candidate", email });
        applications.add(email);
        return new Response(null, { status: 201 });
      },
      time,
    );
  }

  const existing = await submit(existingEmail, "first-browser");
  const unseen = await submit(newEmail, "first-browser");
  assert.equal(existing.status, 202);
  assert.equal(unseen.status, existing.status);
  assert.deepEqual([...unseen.headers], [...existing.headers]);
  assert.deepEqual(await unseen.json(), await existing.json());
  assert.deepEqual([...candidates.values()], [existingCandidate]);
  assert.deepEqual([...applications], [existingEmail]);
  assert.equal(saveAttempts, 0);

  const existingCode = mailbox.get(existingEmail);
  assert.ok(existingCode);
  assert.equal((await submit(newEmail, "first-browser", existingCode)).status, 400);
  assert.equal((await submit(newEmail, "owner-browser")).status, 202);
  const ownerCode = mailbox.get(newEmail);
  assert.ok(ownerCode);
  assert.equal((await submit(newEmail, "first-browser", ownerCode)).status, 400);
  assert.equal((await submit(newEmail, "owner-browser", ownerCode, now + 15 * 60_000)).status, 400);
  assert.equal(saveAttempts, 0);
  assert.equal((await submit(newEmail, "owner-browser", ownerCode)).status, 201);
  assert.equal(saveAttempts, 1);
  assert.equal(candidates.get(newEmail)?.name, "New Candidate");
  assert.ok(applications.has(newEmail));
});

test("application submission rate policy allows a normal burst and stops repeated requests", () => {
  assert.equal(APPLICATION_SUBMISSION_LIMIT, 5);
  for (let count = 1; count <= APPLICATION_SUBMISSION_LIMIT; count += 1) assert.equal(shouldAcceptApplicationSubmission(count), true);
  assert.equal(shouldAcceptApplicationSubmission(APPLICATION_SUBMISSION_LIMIT + 1), false);
  const secret = "test-secret";
  const identity = issueApplicationClientIdentity(secret);
  const headers = new Headers({ cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${identity}`, "x-forwarded-for": "198.51.100.44", "x-real-ip": "198.51.100.44", "cf-connecting-ip": "198.51.100.44" });
  const changedSpoofedAddress = new Headers({ cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${identity}`, "x-forwarded-for": "192.0.2.88", "x-real-ip": "192.0.2.88", "cf-connecting-ip": "192.0.2.88" });
  const clientKey = applicationSubmissionClientKey(headers, secret);
  assert.ok(clientKey);
  assert.equal(applicationSubmissionClientKey(changedSpoofedAddress, secret), clientKey);
  const requestCounts = new Map<string, number>();
  for (let attempt = 1; attempt <= APPLICATION_SUBMISSION_LIMIT + 1; attempt += 1) {
    const requestHeaders = attempt % 2 === 0 ? changedSpoofedAddress : headers;
    const requestKey = applicationSubmissionClientKey(requestHeaders, secret);
    assert.equal(requestKey, clientKey);
    const requestCount = (requestCounts.get(requestKey) ?? 0) + 1;
    requestCounts.set(requestKey, requestCount);
    assert.equal(shouldAcceptApplicationSubmission(requestCount), attempt <= APPLICATION_SUBMISSION_LIMIT);
  }
});

test("application submissions use independent signed browser identities and reject missing or invalid identities", () => {
  const secret = "test-secret";
  const firstIdentity = issueApplicationClientIdentity(secret);
  const secondIdentity = issueApplicationClientIdentity(secret);
  const firstHeaders = new Headers({ cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${firstIdentity}` });
  const secondHeaders = new Headers({ cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${secondIdentity}` });
  const firstKey = applicationSubmissionClientKey(firstHeaders, secret);
  const secondKey = applicationSubmissionClientKey(secondHeaders, secret);
  assert.ok(firstKey);
  assert.ok(secondKey);
  assert.notEqual(firstKey, secondKey);
  const requestCounts = new Map<string, number>();
  for (let attempt = 1; attempt <= APPLICATION_SUBMISSION_LIMIT; attempt += 1) {
    requestCounts.set(firstKey, (requestCounts.get(firstKey) ?? 0) + 1);
  }
  requestCounts.set(secondKey, (requestCounts.get(secondKey) ?? 0) + 1);
  assert.equal(shouldAcceptApplicationSubmission(requestCounts.get(firstKey) ?? 0), true);
  assert.equal(requestCounts.get(secondKey), 1);

  const missingIdentity = new Headers({ "x-forwarded-for": "203.0.113.9", "x-real-ip": "203.0.113.9", "cf-connecting-ip": "203.0.113.9" });
  const tamperedIdentity = `${firstIdentity.slice(0, -1)}${firstIdentity.endsWith("0") ? "1" : "0"}`;
  assert.notEqual(tamperedIdentity, firstIdentity);
  const invalidIdentity = new Headers({ cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${tamperedIdentity}` });
  assert.equal(applicationSubmissionClientKey(missingIdentity, secret), null);
  assert.equal(applicationSubmissionClientKey(invalidIdentity, secret), null);
  assert.equal(verifyApplicationClientIdentity(firstIdentity, "different-secret"), null);
});

test("invalid application bodies use the attempt budget and exhausted clients cannot read the body", async () => {
  let attempts = 0;
  const consumeAttempt = async () => ({ accepted: ++attempts <= APPLICATION_ATTEMPT_LIMIT, retryAfterSeconds: 60 });
  const invalidRequest = () => new Request("https://recruiting.example", {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data" },
    body: "invalid form",
  });

  for (let index = 0; index < APPLICATION_ATTEMPT_LIMIT; index += 1) {
    const result = await readApplicationForm(invalidRequest(), consumeAttempt);
    assert.ok(result instanceof Response);
    assert.equal(result.status, 400);
  }
  const blocked = invalidRequest();
  const body = blocked.body;
  Object.defineProperty(blocked, "body", { get: () => assert.fail("The rejected request body was accessed") });
  const result = await readApplicationForm(blocked, consumeAttempt);
  assert.ok(result instanceof Response);
  assert.equal(result.status, 429);
  assert.equal(result.headers.get("Retry-After"), "60");
  assert.equal(blocked.bodyUsed, false);
  assert.equal(body?.locked, false);
});

test("the application route separates invalid attempts from the five-submission quota", async () => {
  const secret = "route-regression-test";
  const headers = new Headers({ cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${issueApplicationClientIdentity(secret)}` });
  const clientKey = applicationSubmissionClientKey(headers, secret);
  assert.ok(clientKey);
  const counters = new Map<string, { requestCount: number; windowStartedAt: Date }>();
  const limiter = createRecruitingRateLimiter(async (key, _limit, _window, now) => {
    const previous = counters.get(key);
    const counter = {
      requestCount: (previous?.requestCount ?? 0) + 1,
      windowStartedAt: previous?.windowStartedAt ?? now,
    };
    counters.set(key, counter);
    return counter;
  });
  let validations = 0;
  let saves = 0;
  const post = createApplicationPost({
    loadJob: async () => ({ id: "fixture-job" }),
    getClientSecret: () => secret,
    limiter,
    validate: async (form) => {
      validations += 1;
      const fullName = form.get("fullName");
      if (typeof fullName !== "string") return new Response(null, { status: 400 });
      return { fullName };
    },
    submit: async (_job, _submission, identity) => {
      const limit = await limiter.consumeApplicationSubmission(identity.clientKey);
      if (!limit.accepted) return applicationRateLimitResponse(limit.retryAfterSeconds);
      saves += 1;
      return new Response(null, { status: 201 });
    },
  });
  const context = { params: Promise.resolve({ id: "fixture-job" }) };
  const request = (body: FormData | string) => {
    const requestHeaders = new Headers(headers);
    if (typeof body === "string") requestHeaders.set("Content-Type", "multipart/form-data");
    return new Request("https://recruiting.example", { method: "POST", headers: requestHeaders, body });
  };

  // Leave enough attempts to reach the separate submission limit and test its rejection.
  const invalidAttempts = APPLICATION_ATTEMPT_LIMIT - APPLICATION_SUBMISSION_LIMIT - 1;
  assert.ok(invalidAttempts > 1);
  assert.equal((await post(request("invalid form"), context)).status, 400);
  const incomplete = new FormData();
  incomplete.set("email", "casey@example.com");
  for (let index = 1; index < invalidAttempts; index += 1) {
    assert.equal((await post(request(incomplete), context)).status, 400);
  }
  assert.equal(validations, invalidAttempts - 1);
  assert.equal(saves, 0);
  assert.equal(counters.has(clientKey), false);

  const valid = new FormData();
  valid.set("fullName", "Casey Example");
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await post(request(valid), context)).status, 201);
  }
  assert.equal((await post(request(valid), context)).status, 429);
  assert.equal(saves, 5);
  assert.equal(counters.get(clientKey)?.requestCount, 6);
  const attemptCounters = [...counters].filter(([key]) => key !== clientKey);
  assert.equal(attemptCounters.length, 1);
  const [attemptEntry] = attemptCounters;
  assert.ok(attemptEntry);
  const [attemptKey, attemptCounter] = attemptEntry;
  assert.equal(attemptCounter.requestCount, APPLICATION_ATTEMPT_LIMIT);

  const blocked = request(valid);
  const body = blocked.body;
  const previousValidations = validations;
  Object.defineProperty(blocked, "body", { get: () => assert.fail("The rejected request body was accessed") });
  const result = await post(blocked, context);
  assert.equal(result.status, 429);
  const retryAfter = result.headers.get("Retry-After");
  assert.match(retryAfter ?? "", /^[1-9]\d*$/);
  assert.ok(Number(retryAfter) <= APPLICATION_SUBMISSION_WINDOW_MS / 1000);
  assert.equal(blocked.bodyUsed, false);
  assert.equal(body?.locked, false);
  assert.equal(validations, previousValidations);
  assert.equal(saves, 5);
  assert.equal(counters.get(clientKey)?.requestCount, 6);
  assert.equal(counters.get(attemptKey)?.requestCount, APPLICATION_ATTEMPT_LIMIT + 1);
});

test("multipart reconstruction preserves form fields and a maximum-size resume", async () => {
  const fields = { fullName: "Casey Example", email: "casey@example.com", coverNote: "Thank you for your consideration." };
  const bytes = new Uint8Array(MAX_RESUME_BYTES);
  bytes.set(new TextEncoder().encode("%PDF-1.7"));
  bytes.set([0, 127, 128, 255], bytes.length - 4);
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set("resume", new Blob([bytes], { type: "application/pdf" }), "casey-resume.pdf");

  const request = new Request("https://recruiting.example", { method: "POST", body: form });
  const reconstructed = await readApplicationForm(request, async () => ({ accepted: true, retryAfterSeconds: 60 }));
  assert.ok(reconstructed instanceof FormData);
  for (const [name, value] of Object.entries(fields)) assert.equal(reconstructed.get(name), value);
  const resume = reconstructed.get("resume");
  assert.ok(resume && typeof resume !== "string");
  assert.equal(resume.name, "casey-resume.pdf");
  assert.equal(resume.size, MAX_RESUME_BYTES);
  assert.equal(resume.type, "application/pdf");
  assert.deepEqual(new Uint8Array(await resume.arrayBuffer()), bytes);
});

test("oversized application bodies are canceled before multipart parsing", async (t) => {
  const parse = t.mock.method(Response.prototype, "formData");
  const consumeAttempt = async () => ({ accepted: true, retryAfterSeconds: 60 });
  for (const contentLength of [null, "1", String(MAX_APPLICATION_BYTES + 1)]) {
    let reads = 0;
    let canceled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        reads += 1;
        if (reads === 3) controller.close();
        else controller.enqueue(new Uint8Array(reads === 1 ? MAX_APPLICATION_BYTES : 1));
      },
      cancel() {
        canceled = true;
      },
    }, { highWaterMark: 0 });
    const headers = new Headers({ "Content-Type": "multipart/form-data; boundary=fixture" });
    if (contentLength !== null) headers.set("Content-Length", contentLength);
    const init = { method: "POST", headers, body, duplex: "half" };
    const result = await readApplicationForm(new Request("https://recruiting.example", init), consumeAttempt);
    assert.ok(result instanceof Response);
    assert.equal(result.status, 413);
    assert.deepEqual(await result.json(), { error: "Resume must be 5 MB or smaller.", field: "resume" });
    assert.equal(canceled, true);
    assert.equal(reads, contentLength === String(MAX_APPLICATION_BYTES + 1) ? 0 : 2);
  }
  assert.equal(parse.mock.callCount(), 0);
});

test("invalid login attempts use one generic response regardless of account lookup", async () => {
  const first = invalidLoginResponse();
  const second = invalidLoginResponse();
  assert.equal(first.status, 401);
  assert.equal(second.status, 401);
  assert.deepEqual(await first.json(), { message: INVALID_LOGIN_MESSAGE });
  assert.deepEqual(await second.json(), { message: INVALID_LOGIN_MESSAGE });
});

test("sensitive application outcomes and note deletion require confirmation", () => {
  assert.match(applicationStageConfirmation("hired") ?? "", /Move this application to Hired/);
  assert.match(applicationStageConfirmation("rejected") ?? "", /Move this application to Rejected/);
  assert.equal(applicationStageConfirmation("screening"), null);
  assert.match(noteDeletionConfirmation, /cannot be undone/);
});

test("candidate search trims text and enforces the input limit", () => {
  assert.deepEqual(parseCandidateSearch("  casey@example.com  "), { ok: true, search: "casey@example.com" });
  assert.deepEqual(parseCandidateSearch(null), { ok: true, search: "" });
  assert.deepEqual(parseCandidateSearch("x".repeat(121)), { ok: false });
});
