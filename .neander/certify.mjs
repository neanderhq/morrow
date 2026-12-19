import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';

const origin = new URL(process.env.NEANDER_CERTIFICATION_ORIGIN);
const inbox = process.env.NEANDER_CERTIFICATION_INBOX;
const mailToken = process.env.NEANDER_CERTIFICATION_MAIL_TOKEN;
assert.equal(origin.href, `${origin.origin}/`);
assert.equal(origin.protocol, 'https:');
assert.ok(inbox && mailToken, 'Require the verified disposable publisher’s inbox');
const firstApplicant = { address: process.env.NEANDER_CERTIFICATION_EDITOR_INBOX, token: process.env.NEANDER_CERTIFICATION_EDITOR_MAIL_TOKEN };
const secondApplicant = { address: process.env.NEANDER_CERTIFICATION_REVIEWER_INBOX, token: process.env.NEANDER_CERTIFICATION_REVIEWER_MAIL_TOKEN };
assert.ok(firstApplicant.address && firstApplicant.token && secondApplicant.address && secondApplicant.token);
assert.equal(new Set([inbox, firstApplicant.address, secondApplicant.address]).size, 3, 'Require two separate run-scoped applicant inboxes');
const password = `Morrow-${randomUUID()}`;

const cookies = response => response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
async function app(path, expected = 200, { method = 'GET', body, cookie } = {}) {
  const headers = { Origin: origin.origin };
  if (cookie) headers.Cookie = cookie;
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(path, origin), {
    headers, method, body: body instanceof FormData ? body : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  assert.equal(response.status, expected, `${method} ${path}`);
  return response;
}

async function mailRequest(path, expected, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(path, 'https://api.mail.tm'), {
    headers, method, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  const resource = path.split('/')[1];
  assert.equal(response.status, expected, `Disposable mail service ${method} /${resource}`);
  return response;
}

async function mailbox(path, token = mailToken) {
  return (await mailRequest(path, 200, { token })).json();
}

async function setupLink(seen) {
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    for (const listed of (await mailbox('/messages'))['hydra:member']) {
      if (seen.has(listed.id)) continue;
      seen.add(listed.id);
      const message = await mailbox(`/messages/${encodeURIComponent(listed.id)}`);
      if (!message.to.some(item => item.address === inbox)) continue;
      for (const raw of message.text?.match(/https:\/\/[^\s<>]+/g) || []) {
        const url = URL.parse(raw);
        const link = url && URL.parse(url.searchParams.get('link') ?? raw);
        const next = link && URL.parse(link.searchParams.get('continueUrl') ?? '');
        if (next?.origin !== origin.origin || next.pathname !== '/setup') continue;
        const code = link.searchParams.get('oobCode');
        if (code) return code;
      }
    }
    await pause(3_000);
  }
  throw new Error('The verified publisher did not receive a sign-in link for this deployment');
}

async function newApplicationClient(clients) {
  const response = await app('/api/application-client', 200, { method: 'POST' });
  const cookie = cookies(response).split('; ').find(value => value.startsWith('application_client_identity='));
  assert.ok(cookie && !clients.has(cookie), 'Each applicant session receives a distinct cookie');
  clients.add(cookie);
  return cookie;
}

function applicationForm(email) {
  const form = new FormData();
  form.set('fullName', 'Fictional Morrow applicant');
  form.set('email', email);
  form.set('resume', new Blob([makePdf()], { type: 'application/pdf' }), 'fictional-resume.pdf');
  return form;
}

async function requestApplicationCode(path, cookie, body) {
  const response = await app(path, 202, { method: 'POST', cookie, body });
  assert.deepEqual(await response.json(), { verificationRequired: true });
}

async function applicationCode(address, token, seen = new Set()) {
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    const message = (await mailbox('/messages', token))['hydra:member'].find(item =>
      item.subject === 'Verify your application email' && !seen.has(item.id));
    if (message) {
      const delivered = await mailbox(`/messages/${encodeURIComponent(message.id)}`, token);
      assert.ok(delivered.to.some(item => item.address === address), 'Verification mail reached the intended disposable inbox');
      const code = /Enter this code in your application form: (\d{13}\.[A-Za-z0-9_-]{22})/.exec(delivered.text ?? '')?.[1];
      assert.ok(code, 'The external inbox received an application verification code');
      return { id: message.id, code };
    }
    await pause(3_000);
  }
  throw new Error('Morrow did not deliver application verification to the disposable inbox');
}

async function checkSharedNetworkApplicant(path, clients) {
  const { address, token } = secondApplicant;
  // Both recipients use the same runner and published origin.
  const cookie = await newApplicationClient(clients);
  const form = applicationForm(address);
  await requestApplicationCode(path, cookie, form);
  form.set('verificationCode', (await applicationCode(address, token)).code);
  const submitted = await app(path, 201, { method: 'POST', cookie, body: form });
  assert.ok((await submitted.json()).applicationId, 'An unrelated applicant on the shared network can submit');
}

const ready = await app('/ready');
assert.equal(await ready.text(), '');
assert.equal(ready.headers.has('set-cookie'), false);
await app('/api/jobs', 401);
assert.equal((await (await app('/api/setup')).json()).setupRequired, true);
const seen = new Set((await mailbox('/messages'))['hydra:member'].map(message => message.id));
await app('/api/setup', 200, { method: 'POST', body: { action: 'send-link', email: inbox } });
await app('/api/setup', 201, { method: 'POST', body: {
  workspaceName: 'Fictional Morrow recruiting', name: 'Fictional staging recruiter',
  email: inbox, password, code: await setupLink(seen),
} });
const session = cookies(await app('/api/auth/sign-in/email', 200, {
  method: 'POST', body: { email: inbox, password },
}));
assert.ok(session, 'Managed staff sign-in establishes a session');
const currentUser = await (await app('/api/me', 200, { cookie: session })).json();
assert.equal(currentUser.role, 'admin');
assert.ok(currentUser.id);

let applicationId;
let verificationMessageId;
let messageId;
try {
  const { job: opening } = await (await app('/api/jobs', 201, {
    method: 'POST', cookie: session, body: {
      title: 'Fictional Morrow engineer', location: 'Remote', employmentType: 'full_time',
      remote: true, description: 'A fictional job to verify new-workspace publishing and application review.',
      // The jobs API requires the interviewer list, as the job form sends it; a new workspace has none.
      interviewerIds: [],
    },
  })).json();
  assert.ok(opening.id);
  await app(`/api/jobs/${opening.id}/status`, 200, { method: 'POST', cookie: session, body: { action: 'publish' } });
  const { jobs } = await (await app('/api/jobs', 200, { cookie: session })).json();
  assert.ok(jobs.some(job => job.id === opening.id && job.state === 'published'));
  const applicationPath = `/api/careers/${opening.id}/applications`;
  const clients = new Set();
  const applicant = await newApplicationClient(clients);
  const form = applicationForm(firstApplicant.address);
  const previousMail = new Set((await mailbox('/messages', firstApplicant.token))['hydra:member'].map(message => message.id));
  await requestApplicationCode(applicationPath, applicant, form);
  for (let accepted = 1; accepted < 5; accepted++) {
    await requestApplicationCode(applicationPath, await newApplicationClient(clients), form);
  }
  const limited = await app(applicationPath, 429, {
    method: 'POST', cookie: await newApplicationClient(clients), body: form,
  });
  const retryAfter = Number(limited.headers.get('Retry-After'));
  assert.ok(Number.isInteger(retryAfter) && retryAfter > 0 && retryAfter <= 600, 'Recipient throttle provides a retry interval within its ten-minute window');
  console.log('PASS: The sixth application verification request for one recipient returns 429 across distinct client sessions.');

  await checkSharedNetworkApplicant(applicationPath, clients);
  console.log('PASS: A different recipient on the same runner network receives verification and submits an application with HTTP 201.');

  const verification = await applicationCode(firstApplicant.address, firstApplicant.token, previousMail);
  verificationMessageId = verification.id;
  form.set('verificationCode', verification.code);
  const posted = await app(applicationPath, 201, {
    method: 'POST', cookie: applicant, body: form,
  });
  ({ applicationId } = await posted.json());
  assert.ok(applicationId);

  const path = `/api/applications/${applicationId}/rejection-email`;
  const draft = await (await app(path, 200, { cookie: session })).json();
  assert.ok(draft.stageEventId, 'The stored application has an initial stage event');
  const id = randomUUID();
  const subject = `Fictional Morrow staging update ${id}`;
  const body = 'Thank you for applying for this fictional opening.';
  const prepared = await (await app(path, 200, {
    method: 'POST', cookie: session, body: { action: 'prepare', id, stageEventId: draft.stageEventId, subject, body },
  })).json();
  assert.equal(prepared.messages.find(message => message.id === id)?.status, 'queued');
  const dispatch = await (await app(path, 200, {
    method: 'POST', cookie: session, body: { action: 'send', id },
  })).json();
  assert.equal(dispatch.messages.find(message => message.id === id)?.status, 'accepted');

  const deadline = Date.now() + 150_000;
  while (!messageId && Date.now() < deadline) {
    const listed = (await mailbox('/messages', firstApplicant.token))['hydra:member'].find(message => message.subject === subject);
    if (listed) {
      const message = await mailbox(`/messages/${encodeURIComponent(listed.id)}`, firstApplicant.token);
      assert.ok(message.text?.includes(body));
      assert.ok(message.to.some(item => item.address === firstApplicant.address));
      messageId = message.id;
    } else {
      await pause(3_000);
    }
  }
  assert.ok(messageId, 'Morrow delivers the prepared decision email');
} finally {
  await app('/api/auth/sign-out', 200, { method: 'POST', cookie: session, body: {} });
}

await writeFile(process.argv[2], JSON.stringify({
  auth: { status: 'passed', reference: `user:${currentUser.id}` },
  database: { status: 'passed', reference: `application:${applicationId}` },
  email: { status: 'passed', reference: `message:${verificationMessageId}` },
}));

function makePdf() {
  const text = 'BT /F1 14 Tf 50 750 Td (Fictional Morrow candidate - sample resume only) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let document = '%PDF-1.7\n'; const offsets = [0];
  for (const [index, body] of objects.entries()) { offsets.push(Buffer.byteLength(document)); document += `${index+1} 0 obj\n${body}\nendobj\n`; }
  const xref = Buffer.byteLength(document);
  document += `xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) document += `${String(offset).padStart(10, '0')} 00000 n \n`;
  document += `trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(document);
}
