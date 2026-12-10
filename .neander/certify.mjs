import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';

const origin = new URL(process.env.NEANDER_CERTIFICATION_ORIGIN);
const password = process.env.NEANDER_CERTIFICATION_DEMO_PASSWORD;
const inbox = process.env.NEANDER_CERTIFICATION_INBOX;
const mailToken = process.env.NEANDER_CERTIFICATION_MAIL_TOKEN;
assert.equal(origin.href, `${origin.origin}/`);
assert.equal(origin.protocol, 'https:');
assert.ok(password && inbox && mailToken, 'Require the disposable staff credential and inbox');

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

async function mailbox(path) {
  const response = await fetch(new URL(path, 'https://api.mail.tm'), {
    headers: { Authorization: `Bearer ${mailToken}` }, redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, 'Read the disposable mailbox');
  return response.json();
}

const ready = await app('/ready');
assert.equal(await ready.text(), '');
assert.equal(ready.headers.has('set-cookie'), false);
await app('/api/jobs', 401);
const session = cookies(await app('/api/auth/sign-in/email', 200, {
  method: 'POST', body: { email: 'admin@morrow.test', password },
}));
assert.ok(session, 'Managed staff sign-in establishes a session');
const currentUser = await (await app('/api/me', 200, { cookie: session })).json();
assert.equal(currentUser.role, 'admin');
assert.ok(currentUser.id);

let applicationId;
let messageId;
try {
  const { jobs } = await (await app('/api/jobs', 200, { cookie: session })).json();
  const opening = jobs.find(job => job.state === 'published');
  assert.ok(opening, 'The fictional seed includes an open job');
  const applicant = cookies(await app('/api/application-client', 200, { method: 'POST' }));
  assert.ok(applicant);
  const form = new FormData();
  form.set('fullName', 'Fictional Morrow reviewer');
  form.set('email', inbox);
  form.set('resume', new Blob([makePdf()], { type: 'application/pdf' }), 'fictional-resume.pdf');
  const challengeSubject = 'Verify your application email';
  const oldMessages = new Set((await mailbox('/messages'))['hydra:member'].map(message => message.id));
  const applicationPath = `/api/careers/${opening.id}/applications`;
  await app(applicationPath, 202, { method: 'POST', cookie: applicant, body: form });
  let verificationCode;
  const verificationDeadline = Date.now() + 150_000;
  while (!verificationCode && Date.now() < verificationDeadline) {
    const listed = (await mailbox('/messages'))['hydra:member'].find(message =>
      message.subject === challengeSubject && !oldMessages.has(message.id));
    if (listed) {
      const message = await mailbox(`/messages/${encodeURIComponent(listed.id)}`);
      assert.ok(message.to.some(item => item.address === inbox));
      verificationCode = /Enter this code in your application form: (\d{13}\.[A-Za-z0-9_-]{22})/.exec(message.text ?? '')?.[1];
      assert.ok(verificationCode, 'The verification email contains the application code');
    } else {
      await pause(3_000);
    }
  }
  assert.ok(verificationCode, 'Morrow delivers the application verification email');
  form.set('verificationCode', verificationCode);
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
    const listed = (await mailbox('/messages'))['hydra:member'].find(message => message.subject === subject);
    if (listed) {
      const message = await mailbox(`/messages/${encodeURIComponent(listed.id)}`);
      assert.ok(message.text?.includes(body));
      assert.ok(message.to.some(item => item.address === inbox));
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
  email: { status: 'passed', reference: `message:${messageId}` },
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
