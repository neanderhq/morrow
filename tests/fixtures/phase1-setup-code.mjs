// Supply the disposable credential to the existing Phase 1 HTTP setup fixture.
import assert from 'node:assert/strict';

const setupCode = process.env.MORROW_PHASE1_SETUP_CODE;
delete process.env.MORROW_PHASE1_SETUP_CODE;
assert.ok(/^[A-Za-z0-9_-]{43}$/.test(setupCode ?? ''), 'Phase 1 setup code is missing or invalid');
const setupUrl = new URL('/api/setup', process.argv[2]);
const fetch = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url !== setupUrl.href) return fetch(input, init);

  const request = new Request(input, init);
  if (request.method !== 'POST' ||
      request.headers.get('origin') !== setupUrl.origin ||
      !request.headers.get('content-type')?.includes('application/json')) {
    return fetch(request);
  }

  const body = await request.clone().json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.hasOwn(body, 'setupCode')) {
    return fetch(request);
  }

  request.headers.delete('content-length');
  return fetch(new Request(request, {
    body: JSON.stringify({ ...body, setupCode }),
    redirect: 'error',
  }));
};
