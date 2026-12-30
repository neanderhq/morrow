// Built-image check: with the trusted client IP binding set, public application and staff
// sign-in limits key on the header it names, not on browser identities or X-Forwarded-For.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { makePdf } from './fixtures/resume.mjs';

// Stands in for the header Neander's load balancer sets; the binding names it.
export const TRUSTED_FIXTURE_HEADER = 'X-Morrow-Fixture-Client-IP';
// APPLICATION_SOURCE_LIMIT in server/application-rate-limit-policy.ts.
const SOURCE_APPLICATIONS = 30;
const hex = () => randomUUID().slice(0, 4);

export async function checkTrustedClientSource(origin, jobId) {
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
  const application = (email) => {
    const form = new FormData();
    form.set('fullName', 'Fictional Source Candidate');
    form.set('email', email);
    form.set('resume', new Blob([makePdf()], { type: 'application/pdf' }), 'sample.pdf');
    return form;
  };

  // Every request uses a new browser identity and a new address in one /64.
  const network = `2001:db8:${hex()}:${hex()}`;
  for (let index = 1; index <= 10; index += 1) {
    const incomplete = new FormData();
    incomplete.set('email', `source-incomplete-${index}@candidate.test`);
    assert.equal((await (await applicant(`${network}::${index.toString(16)}`))(incomplete)).status, 400);
  }
  const statusesFor = await Promise.all(Array.from({ length: SOURCE_APPLICATIONS + 1 }, async (_, index) =>
    (await (await applicant(`${network}::${(index + 1).toString(16)}`))(application(`source-${index}-${randomUUID()}@candidate.test`))).status));
  assert.deepEqual([201, 429].map((status) => statusesFor.filter((item) => item === status).length), [SOURCE_APPLICATIONS, 1],
    'Broken forms do not spend the address budget, and concurrent applications cannot exceed it');
  assert.equal((await (await applicant(`198.51.100.${randomInt(1, 255)}`))(application(`source-other-${randomUUID()}@candidate.test`))).status, 201,
    'Another client address keeps its own budget');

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
  console.log('PASS: Trusted client address application budget for fresh browser identities and one IPv6 /64, and staff sign-in.');
}
