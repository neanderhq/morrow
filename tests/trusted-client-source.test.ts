import assert from "node:assert/strict";
import test from "node:test";
import { APPLICATION_BROWSER_LIMIT, APPLICATION_CLIENT_ID_COOKIE, APPLICATION_SOURCE_LIMIT, APPLICATION_SOURCE_UPLOAD_LIMIT, APPLICATION_UNKNOWN_SOURCE_LIMIT, APPLICATION_WINDOW_MS, applicationSourceKey, createRecruitingRateLimiter, issueApplicationClientIdentity, type RecordRequest } from "../server/application-rate-limit-policy.ts";
import { createApplicationPost } from "../server/application-form-data.ts";
import { trustedClientSource } from "../server/client-source.ts";

const HEADER = "X-Neander-Client-IP";

async function withTrustedHeader<T>(value: string | undefined, run: () => Promise<T> | T) {
  const previous = process.env.TRUSTED_CLIENT_IP_HEADER;
  if (value === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
  else process.env.TRUSTED_CLIENT_IP_HEADER = value;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.TRUSTED_CLIENT_IP_HEADER;
    else process.env.TRUSTED_CLIENT_IP_HEADER = previous;
  }
}

test("the trusted client source reads only the header the binding names", async () => {
  const source = (headers: Record<string, string>, name = HEADER) => trustedClientSource(new Headers(headers), name);
  const spoofed = { "x-forwarded-for": "192.0.2.1", "x-real-ip": "192.0.2.2", "cf-connecting-ip": "192.0.2.3" };

  await withTrustedHeader(undefined, () => assert.equal(trustedClientSource(new Headers({ [HEADER]: "198.51.100.7", ...spoofed })), null,
    "Without the binding no header is trusted"));
  await withTrustedHeader(HEADER, () => assert.equal(trustedClientSource(new Headers({ [HEADER]: "198.51.100.7" })), "198.51.100.7",
    "The binding's value names the header"));
  assert.equal(source({ [HEADER]: "198.51.100.7", ...spoofed }, ""), null);
  assert.equal(source({ [HEADER]: "198.51.100.7" }, "not a header name"), null);
  assert.equal(source(spoofed), null, "X-Forwarded-For and similar headers are never a fallback");
  assert.equal(source({ [HEADER]: "198.51.100.7", ...spoofed }), "198.51.100.7");
  assert.equal(source({ [HEADER.toLowerCase()]: " 198.51.100.7 " }), "198.51.100.7");
  for (const invalid of ["198.51.100.7, 192.0.2.1", "unknown", "198.51.100.300", "", "fe80::1%eth0"]) {
    assert.equal(source({ [HEADER]: invalid }), null, invalid);
  }

  const network = source({ [HEADER]: "2001:db8:1:2::1" });
  assert.equal(network, "2001:db8:1:2::/64");
  assert.equal(source({ [HEADER]: "2001:0DB8:0001:0002:ffff:0:0:abcd" }), network, "Addresses in one /64 share a source");
  assert.equal(source({ [HEADER]: "2001:db8:1:3::1" }), "2001:db8:1:3::/64");
  assert.equal(source({ [HEADER]: "::1" }), "0:0:0:0::/64");
  assert.equal(source({ [HEADER]: "::ffff:198.51.100.7" }), "198.51.100.7", "An IPv4-mapped address counts as IPv4");
  assert.equal(source({ [HEADER]: "::ffff:c633:6407" }), "198.51.100.7");
});

test("source keys are secret-scoped and need both the binding and a secret", async () => {
  const headers = new Headers({ [HEADER]: "198.51.100.7" });
  await withTrustedHeader(HEADER, () => {
    const key = applicationSourceKey(headers, "first-secret");
    assert.match(key ?? "", /^[0-9a-f]{64}$/);
    assert.equal(applicationSourceKey(new Headers({ [HEADER]: "198.51.100.7" }), "first-secret"), key);
    assert.notEqual(applicationSourceKey(headers, "second-secret"), key);
    assert.notEqual(applicationSourceKey(new Headers({ [HEADER]: "198.51.100.8" }), "first-secret"), key);
    assert.equal(applicationSourceKey(headers, ""), null);
  });
  await withTrustedHeader(undefined, () => assert.equal(applicationSourceKey(headers, "first-secret"), null));
});

function countingLimiter() {
  const counters = new Map<string, { requestCount: number; windowStartedAt: Date }>();
  const record: RecordRequest = async (key, _limit, _windowMs, now) => {
    const previous = counters.get(key);
    const counter = { requestCount: (previous?.requestCount ?? 0) + 1, windowStartedAt: previous?.windowStartedAt ?? now };
    counters.set(key, counter);
    return counter;
  };
  return createRecruitingRateLimiter(record);
}

function applyRoute(secret: string) {
  const saved: string[] = [];
  const post = createApplicationPost({
    loadJob: async () => ({ id: "fixture-job" }), getClientSecret: () => secret, limiter: countingLimiter(),
    validate: async (form) => String(form.get("email") ?? "") || new Response(null, { status: 400 }),
    save: async (_job, email) => { saved.push(email); return new Response(null, { status: 201 }); },
  });
  let requests = 0;
  // One applicant is one browser identity; every request also rotates X-Forwarded-For.
  const applicant = (address: string) => {
    const cookie = `${APPLICATION_CLIENT_ID_COOKIE}=${issueApplicationClientIdentity(secret)}`;
    return async (email?: string) => {
      requests += 1;
      const form = new FormData();
      if (email) form.set("email", email);
      return post(new Request("https://recruiting.example", {
        method: "POST", headers: { cookie, [HEADER]: address, "x-forwarded-for": `192.0.2.${requests % 250}` }, body: form,
      }), { params: Promise.resolve({ id: "fixture-job" }) });
    };
  };
  return { saved, applicant };
}

test("people behind one address can all apply, and the shared limit then applies", async () => {
  const { saved, applicant } = applyRoute("source-budget-test");
  await withTrustedHeader(HEADER, async () => {
    for (let index = 0; index < 40; index += 1) assert.equal((await applicant("2001:db8:7:7::1")()).status, 400);
    for (let index = 0; index < APPLICATION_SOURCE_LIMIT; index += 1)
      assert.equal((await applicant(`2001:db8:7:7::${(index + 1).toString(16)}`)(`office-${index}@example.test`)).status, 201, "Broken forms do not use up the network's applications");
    const limited = await applicant("2001:db8:7:7::ffff")("one-more@example.test");
    assert.equal(limited.status, 429, "A new browser identity and another address in the same /64 share the budget");
    const retryAfter = Number(limited.headers.get("Retry-After"));
    assert.ok(retryAfter > 60 && retryAfter <= APPLICATION_WINDOW_MS / 1000);
    assert.equal(saved.length, APPLICATION_SOURCE_LIMIT);
    assert.equal((await applicant("198.51.100.7")("elsewhere@example.test")).status, 201, "Another client address keeps its own budget");
  });
});

test("uploads are limited before they are read, also when the form is broken", async () => {
  const { applicant } = applyRoute("upload-budget-test");
  await withTrustedHeader(HEADER, async () => {
    for (let index = 0; index < APPLICATION_SOURCE_UPLOAD_LIMIT; index += 1) assert.equal((await applicant("198.51.100.8")()).status, 400);
    assert.equal((await applicant("198.51.100.8")()).status, 429);
  });
});

test("without a trusted address, fresh browser identities still share one limit", async () => {
  const { saved, applicant } = applyRoute("unknown-budget-test");
  await withTrustedHeader(undefined, async () => {
    for (let index = 0; index < APPLICATION_UNKNOWN_SOURCE_LIMIT; index += 1) assert.equal((await applicant("203.0.113.9")(`unknown-${index}@example.test`)).status, 201);
    assert.equal((await applicant("203.0.113.9")("one-more@example.test")).status, 429);
    assert.equal(saved.length, APPLICATION_UNKNOWN_SOURCE_LIMIT);
  });
});

test("one busy browser neither spends its network's budget nor blocks an address for someone else", async () => {
  const limiter = countingLimiter(), secret = "browser-budget-test";
  for (let index = 0; index < 25; index += 1)
    assert.equal((await limiter.consumeApplicationBudget(secret, "one-browser", "office")).accepted, index < APPLICATION_BROWSER_LIMIT);
  for (let index = APPLICATION_BROWSER_LIMIT; index < APPLICATION_SOURCE_LIMIT; index += 1)
    assert.equal((await limiter.consumeApplicationBudget(secret, `fresh-${index}`, "office")).accepted, true);
  assert.equal((await limiter.consumeApplicationBudget(secret, "one-more", "office")).accepted, false);
  assert.equal((await limiter.consumeApplicationBudget(secret, "one-more", "elsewhere")).accepted, true);
});
