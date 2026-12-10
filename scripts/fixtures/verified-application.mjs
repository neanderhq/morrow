import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

export async function verifiedApplication(origin, path, form) {
  assert.equal(new URL(origin).hostname, '127.0.0.1');
  const identity = await fetch(new URL('/api/application-client', origin), { method: 'POST', headers: { origin } });
  assert.equal(identity.status, 200);
  const cookie = identity.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  const submit = async () => {
    const response = await fetch(new URL(path, origin), { method: 'POST', headers: { origin, cookie }, body: form });
    return { response, json: await response.json() };
  };
  const challenge = await submit();
  if (challenge.response.status !== 202) return challenge;

  const { MORROW_FIXTURE_MAILBOX_CONTAINER: container, MORROW_FIXTURE_MAILBOX_ORIGIN: mailbox } = process.env;
  assert.match(container ?? '', /^morrow-check-[0-9a-f-]+$/);
  const url = new URL('/messages', mailbox);
  assert.equal(url.hostname, '127.0.0.1');
  url.searchParams.set('recipient', String(form.get('email')).trim().toLowerCase());
  const { stdout } = await exec('docker', ['exec', container, 'node', '-e',
    'fetch(process.argv[1]).then(async r => { if (!r.ok) throw new Error("Fixture mailbox unavailable"); console.log(await r.text()); })', url.href], { timeout: 10_000 });
  const message = JSON.parse(stdout).at(-1);
  const code = message?.match(/^Enter this code in your application form: (\d{13}\.[A-Za-z0-9_-]{22})/)?.[1];
  assert.ok(code, 'The isolated mailbox must receive a verification code');
  form.set('verificationCode', code);
  return submit();
}
