// Built-image check: with the trusted client IP binding set, public application and staff
// sign-in limits key on the header it names, not on browser identities or X-Forwarded-For.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { makePdf } from './fixtures/resume.mjs';

// Stands in for the header Neander's load balancer sets; the binding names it.
export const TRUSTED_FIXTURE_HEADER = 'X-Morrow-Fixture-Client-IP';
// APPLICATION_SOURCE_EMAIL_LIMIT and APPLICATION_EMAIL_LIMIT in server/application-rate-limit-policy.ts.
const SOURCE_EMAILS = 30;
const RECIPIENT_EMAILS = 5;
const hex = () => randomUUID().slice(0, 4);

export async function checkTrustedClientSource(origin, jobId, mailbox) {
  let requests = 0;
  const headers = (address) => {
    requests += 1;
    return { origin, [TRUSTED_FIXTURE_HEADER]: address, 'x-forwarded-for': `192.0.2.${requests % 250}` };
  };
  // One applicant is one new browser identity at one address.
  const applicant = async (address) => {
    const identity = await fetch(new URL('/api/application-client', origin), { method: 'POST', headers: { origin } });
    assert.equal(identity.status, 200);
    const cookie = identity.headers.getSetCookie().map((value) => value.split(';', 1)[0]).join('; ');
    return (form) => fetch(new URL(`/api/careers/${jobId}/applications`, origin), {
      method: 'POST', headers: { ...headers(address), cookie }, body: form,
    });
  };
  const application = (email, verificationCode) => {
    const form = new FormData();
    form.set('fullName', 'Fictional Source Candidate');
    form.set('email', email);
    form.set('resume', new Blob([makePdf()], { type: 'application/pdf' }), 'sample.pdf');
    if (verificationCode) form.set('verificationCode', verificationCode);
    return form;
  };
  const mailedTo = async (email) => (await mailbox.attempts()).some(({ body }) => body.Destination.ToAddresses.includes(email));

  // Applicants behind one office or event address all request a code before anyone submits.
  // Every request uses a new browser identity and a new address in one /64.
  const network = `2001:db8:${hex()}:${hex()}`;
  for (let index = 1; index <= 10; index += 1) {
    const incomplete = new FormData();
    incomplete.set('email', `source-incomplete-${index}@candidate.test`);
    assert.equal((await (await applicant(`${network}::${index.toString(16)}`))(incomplete)).status, 400);
  }
  const office = [];
  for (let index = 1; index <= SOURCE_EMAILS; index += 1) {
    const email = `source-${index}-${randomUUID()}@candidate.test`;
    const send = await applicant(`${network}::${index.toString(16)}`);
    assert.equal((await send(application(email))).status, 202, 'Incomplete forms do not spend the address email budget');
    office.push({ email, send });
  }
  const blockedEmail = `source-blocked-${randomUUID()}@candidate.test`;
  const blocked = await (await applicant(`${network}::ffff`))(application(blockedEmail));
  assert.equal(blocked.status, 429, 'A fresh browser identity does not reset its client address email budget');
  assert.ok(Number(blocked.headers.get('retry-after')) > 60, 'The address budget reports its ten-minute window');
  assert.ok(!(await mailedTo(blockedEmail)), 'A throttled client address sends no verification email');
  for (const { email, send } of office) {
    assert.equal((await send(application(email, await mailbox.code(email)))).status, 201,
      'Applicants can submit delivered codes after their address has used its email budget');
  }
  assert.equal((await (await applicant(`198.51.100.${randomInt(1, 255)}`))(application(`source-other-${randomUUID()}@candidate.test`))).status, 202,
    'Another client address keeps its own budget');

  // A recipient at the limit denies the request, so nothing is sent and the network keeps its whole budget.
  const capped = `source-capped-${randomUUID()}@candidate.test`;
  const cappedNetwork = `2001:db8:${hex()}:${hex()}`;
  for (let index = 1; index <= RECIPIENT_EMAILS; index += 1) {
    assert.equal((await (await applicant(`2001:db8:${hex()}:${hex()}::1`))(application(capped))).status, 202);
  }
  const denied = await Promise.all(Array.from({ length: SOURCE_EMAILS }, async (_, index) =>
    (await (await applicant(`${cappedNetwork}::${(index + 1).toString(16)}`))(application(capped))).status));
  assert.deepEqual(new Set(denied), new Set([429]));
  const afterCapped = await Promise.all(Array.from({ length: SOURCE_EMAILS + 1 }, async (_, index) =>
    (await (await applicant(`${cappedNetwork}::${(index + 1).toString(16)}`))(application(`source-after-${index}-${randomUUID()}@candidate.test`))).status));
  assert.deepEqual([202, 429].map((status) => afterCapped.filter((item) => item === status).length), [SOURCE_EMAILS, 1],
    'Requests for a capped recipient do not spend the address budget, and concurrent requests cannot exceed it');

  const signIn = (address) => fetch(new URL('/api/auth/sign-in/email', origin), {
    method: 'POST',
    headers: { ...headers(address), 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'unknown@morrow.test', password: 'Fictional-wrong-password!' }),
  });
  const loginSource = `2001:db8:${hex()}:${hex()}::1`;
  const statuses = [];
  for (let attempt = 0; attempt < 4; attempt += 1) statuses.push((await signIn(loginSource)).status);
  assert.deepEqual(statuses, [401, 401, 401, 429], 'Changing X-Forwarded-For does not reset the sign-in limit');
  assert.equal((await signIn(`2001:db8:${hex()}:${hex()}::1`)).status, 401, 'Another client address can still sign in');
  console.log('PASS: Trusted client address email budget for fresh browser identities and one IPv6 /64, submissions after a code burst, a capped recipient, and staff sign-in.');
}
