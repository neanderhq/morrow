import assert from "node:assert/strict";
import test from "node:test";
import { APPLICATION_ATTEMPT_LIMIT, APPLICATION_CLIENT_ID_COOKIE, APPLICATION_SOURCE_ATTEMPT_LIMIT, APPLICATION_SOURCE_WINDOW_MS, applicationSourceKey, createRecruitingRateLimiter, issueApplicationClientIdentity } from "../server/application-rate-limit-policy.ts";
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

test("fresh browser identities from one trusted address share the source attempt budget", async () => {
  const secret = "source-budget-test";
  const counters = new Map<string, { requestCount: number; windowStartedAt: Date; windowMs: number }>();
  const limiter = createRecruitingRateLimiter(async (key, _limit, windowMs, now) => {
    const previous = counters.get(key);
    const counter = { requestCount: (previous?.requestCount ?? 0) + 1, windowStartedAt: previous?.windowStartedAt ?? now, windowMs };
    counters.set(key, counter);
    return counter;
  });
  let verified = 0;
  const post = createApplicationPost({
    loadJob: async () => ({ id: "fixture-job" }),
    getClientSecret: () => secret,
    limiter,
    validate: async () => ({}),
    verify: async () => {
      verified += 1;
      return new Response(null, { status: 202 });
    },
    save: async () => assert.fail("No submission is verified in this test"),
  });
  const context = { params: Promise.resolve({ id: "fixture-job" }) };
  let requests = 0;
  const freshClient = (address: string) => {
    requests += 1;
    const form = new FormData();
    form.set("fullName", "Fictional Applicant");
    return new Request("https://recruiting.example", {
      method: "POST",
      headers: {
        cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${issueApplicationClientIdentity(secret)}`,
        [HEADER]: address,
        "x-forwarded-for": `192.0.2.${requests % 250}`,
      },
      body: form,
    });
  };

  await withTrustedHeader(HEADER, async () => {
    for (let index = 0; index < APPLICATION_SOURCE_ATTEMPT_LIMIT; index += 1) {
      assert.equal((await post(freshClient("2001:db8:7:7::1"), context)).status, 202);
    }
    const limited = await post(freshClient("2001:db8:7:7::2"), context);
    assert.equal(limited.status, 429, "A new browser identity and another address in the same /64 share the budget");
    const retryAfter = Number(limited.headers.get("Retry-After"));
    assert.ok(retryAfter > 60 && retryAfter <= APPLICATION_SOURCE_WINDOW_MS / 1000);
    assert.equal(verified, APPLICATION_SOURCE_ATTEMPT_LIMIT, "A throttled source sends no verification email");

    assert.equal((await post(freshClient("198.51.100.7"), context)).status, 202, "Another client address keeps its own budget");
    assert.equal((await post(freshClient("2001:db8:7:8::1"), context)).status, 202);
  });

  await withTrustedHeader(undefined, async () => {
    for (let index = 0; index <= APPLICATION_SOURCE_ATTEMPT_LIMIT; index += 1) {
      assert.equal((await post(freshClient("203.0.113.9"), context)).status, 202,
        "Without the binding only the browser and recipient limits apply");
    }
  });
});

test("a browser over its own attempt budget does not spend its network's budget", async () => {
  const secret = "source-budget-order-test";
  const counts = new Map<string, number>();
  const limiter = createRecruitingRateLimiter(async (key, _limit, _windowMs, now) => {
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { requestCount: counts.get(key) ?? 0, windowStartedAt: now };
  });
  const identity = new Headers({ cookie: `${APPLICATION_CLIENT_ID_COOKIE}=${issueApplicationClientIdentity(secret)}`, [HEADER]: "198.51.100.9" });
  await withTrustedHeader(HEADER, async () => {
    const sourceKey = applicationSourceKey(identity, secret);
    assert.ok(sourceKey);
    for (let index = 0; index < 25; index += 1) await limiter.consumeApplicationAttempt("one-browser", sourceKey);
    assert.equal(counts.get(sourceKey), APPLICATION_ATTEMPT_LIMIT, "Only the browser's accepted attempts reach the source budget");
  });
});
