import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

export const fixturePort = 9183;
export const fixtureSender = 'recruiting@morrow.test';
export const fixtureConfigurationSet = 'morrow-fixture';

function createProvider(createServer, fixtureSender) {
  const attempts = [];
  const byRequest = new Map();
  return createServer(async (req, res) => {
    const send = (status, value, type) => {
      res.writeHead(status, {'content-type': 'application/json', ...(type ? {'x-amzn-errortype': type} : {})});
      res.end(JSON.stringify(value));
    };
    if (req.url === '/stats' && req.method === 'GET') return send(200, attempts);
    if (req.method !== 'POST' || req.url !== '/v2/email/outbound-emails' || !req.headers.authorization?.includes('Credential=morrow-fixture-key/'))
      return send(403, {message:'Invalid fixture authority'}, 'AccessDeniedException');
    let raw = '';
    for await (const part of req) raw += part;
    const body = JSON.parse(raw);
    const key = body.EmailTags?.find(tag => ['MorrowRejectionId', 'MorrowApplicationVerification'].includes(tag.Name))?.Value;
    if (!key || body.FromEmailAddress !== fixtureSender || body.ConfigurationSetName !== 'morrow-fixture' ||
        !body.Destination.ToAddresses.every(x => /@candidate\.test$/.test(x)))
      return send(400, {message:'Invalid fixture message'}, 'BadRequestException');
    const previous = byRequest.get(key) || 0;
    byRequest.set(key, previous + 1);
    attempts.push({key, body});
    if (body.Content.Simple.Subject.Data === 'Fixture definite failure' && !previous) return send(400, {message:'Fixture refusal'}, 'MessageRejected');
    if (body.Content.Simple.Subject.Data === 'Fixture definite failure') await new Promise(resolve => setTimeout(resolve, 350));
    if (body.Content.Simple.Subject.Data === 'Fixture uncertain outcome') return send(503, {message:'Fixture lost outcome'}, 'ServiceUnavailableException');
    return send(200, {MessageId:'fixture-provider-' + key});
  });
}

const exec = promisify(execFile);

export function fixtureSettings(port) {
  return [
    'MORROW_TEST_EMAIL_ENDPOINT=http://127.0.0.1:' + port,
    'AWS_SES_CONFIGURATION_SET=' + fixtureConfigurationSet,
    'AWS_REGION=us-east-1',
    'NEANDER_EMAIL_FROM=' + fixtureSender,
    '',
  ].join('\n');
}

export async function openEmailFixture({ port = fixturePort, container, reuse = false } = {}) {
  const attempts = async () => {
    const endpoint = 'http://127.0.0.1:' + port + '/stats';
    if (container) {
      const { stdout } = await exec('docker', ['exec', container, 'node', '-e',
        'fetch(process.argv[1]).then(r => r.text()).then(console.log)', endpoint]);
      return JSON.parse(stdout);
    }
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(3000) });
    assert.equal(response.status, 200);
    return response.json();
  };
  let server;
  if (container) {
    const source = 'const provider = (' + createProvider.toString() + ')(require("node:http").createServer, process.argv[1]);'
      + 'provider.listen(Number(process.argv[2]), "127.0.0.1");';
    if (!reuse) await exec('docker', ['exec', '-d', container, 'node', '-e', source, fixtureSender, String(port)]);
    for (let i = 0; ; i++) {
      try { await attempts(); break; } catch (error) {
        if (i === 19) throw error;
        await delay(250);
      }
    }
  } else {
    server = createProvider(createServer, fixtureSender);
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    port = server.address().port;
  }
  return {
    port,
    attempts,
    async code(email) {
      const message = (await attempts()).findLast(({ body }) =>
        body.Content.Simple.Subject.Data === 'Verify your application email'
        && body.Destination.ToAddresses.includes(email.toLowerCase()));
      const code = /Enter this code in your application form: (\d{13}\.[A-Za-z0-9_-]{22})/.exec(message?.body.Content.Simple.Body.Text.Data ?? '')?.[1];
      assert.ok(code, 'The local SES receiver captured the requested verification code');
      return code;
    },
    async close() {
      if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}

export async function submitFixtureApplication(origin, jobId, form, mailbox) {
  const identity = await fetch(new URL('/api/application-client', origin), { method: 'POST', headers: { origin } });
  assert.equal(identity.status, 200);
  const cookie = identity.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  const post = () => fetch(new URL('/api/careers/' + jobId + '/applications', origin), {
    method: 'POST', headers: { origin, cookie }, body: form,
  });
  let response = await post();
  if (response.status === 202) {
    await response.json();
    form.set('verificationCode', await mailbox.code(form.get('email')));
    response = await post();
  }
  return { response, json: await response.json() };
}
