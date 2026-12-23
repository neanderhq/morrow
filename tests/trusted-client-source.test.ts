import assert from "node:assert/strict";
import test from "node:test";
import { APPLICATION_CLIENT_ID_COOKIE, APPLICATION_EMAIL_LIMIT, APPLICATION_EMAIL_WINDOW_MS, APPLICATION_SOURCE_EMAIL_LIMIT, applicationSourceKey, createRecruitingRateLimiter, issueApplicationClientIdentity, type RecordRequest } from "../server/application-rate-limit-policy.ts";
import { applicationRateLimitResponse, createApplicationPost } from "../server/application-form-data.ts";
import { issueApplicationEmailCode, verifyApplicationEmailCode } from "../server/application-email-code.ts";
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

// Stands in for the database: a denied reservation restores the counters, as a rollback does.
function countingLimiter() {
  const counters = new Map<string, { requestCount: number; windowStartedAt: Date }>();
  const record: RecordRequest = async (key, _limit, _windowMs, now) => {
    const previous = counters.get(key);
    const counter = { requestCount: (previous?.requestCount ?? 0) + 1, windowStartedAt: previous?.windowStartedAt ?? now };
    counters.set(key, counter);
    return counter;
  };
  return createRecruitingRateLimiter(record, async (reserve) => {
    const before = new Map(counters);
    const limit = await reserve(record);
    if (!limit.accepted) {
      counters.clear();
      for (const [key, counter] of before) counters.set(key, counter);
    }
    return limit;
  });
}

test("applicants behind one trusted address who all request codes first can all submit", async () => {
  const secret = "source-budget-test";
  const limiter = countingLimiter();
  const mailbox = new Map<string, string>();
  const saved: string[] = [];
  const post = createApplicationPost({
    loadJob: async () => ({ id: "fixture-job" }),
    getClientSecret: () => secret,
    limiter,
    validate: async (form) => {
      const email = String(form.get("email") ?? "");
      return email ? { email, verificationCode: String(form.get("verificationCode") ?? "") } : new Response(null, { status: 400 });
    },
    // The application route's order: a delivered code is checked, otherwise the email budgets apply before a send.
    verify: async (_job, { email, verificationCode }, clientKey, routeSecret, sourceKey) => {
      if (verificationCode) return verifyApplicationEmailCode(routeSecret, email, verificationCode) ? undefined : new Response(null, { status: 400 });
      const limit = await limiter.consumeVerificationEmail(routeSecret, clientKey, sourceKey, email);
      if (!limit.accepted) return applicationRateLimitResponse(limit.retryAfterSeconds);
      mailbox.set(email, issueApplicationEmailCode(routeSecret, email));
      return new Response(null, { status: 202 });
    },
    save: async (_job, { email }) => {
      saved.push(email);
      return new Response(null, { status: 201 });
    },
  });
  const context = { params: Promise.resolve({ id: "fixture-job" }) };
  let requests = 0;
  // One applicant is one browser identity; every request also rotates X-Forwarded-For.
  const applicant = (address: string) => {
    const cookie = `${APPLICATION_CLIENT_ID_COOKIE}=${issueApplicationClientIdentity(secret)}`;
    return (fields: Record<string, string>) => {
      requests += 1;
      const form = new FormData();
      for (const [name, value] of Object.entries(fields)) form.set(name, value);
      return post(new Request("https://recruiting.example", {
        method: "POST",
        headers: { cookie, [HEADER]: address, "x-forwarded-for": `192.0.2.${requests % 250}` },
        body: form,
      }), context);
    };
  };

  await withTrustedHeader(HEADER, async () => {
    for (let index = 0; index < 40; index += 1) {
      assert.equal((await applicant("2001:db8:7:7::1")({})).status, 400, "Invalid forms send no email and spend no address budget");
    }
    const office = Array.from({ length: APPLICATION_SOURCE_EMAIL_LIMIT }, (_, index) => ({
      email: `office-${index}@example.test`,
      send: applicant(`2001:db8:7:7::${(index + 1).toString(16)}`),
    }));
    for (const { email, send } of office) assert.equal((await send({ email })).status, 202);
    assert.equal(mailbox.size, APPLICATION_SOURCE_EMAIL_LIMIT);

    const limited = await applicant("2001:db8:7:7::ffff")({ email: "one-more@example.test" });
    assert.equal(limited.status, 429, "A new browser identity and another address in the same /64 share the email budget");
    const retryAfter = Number(limited.headers.get("Retry-After"));
    assert.ok(retryAfter > 60 && retryAfter <= APPLICATION_EMAIL_WINDOW_MS / 1000);
    assert.ok(!mailbox.has("one-more@example.test"), "A throttled address sends no verification email");

    for (const { email, send } of office) {
      assert.equal((await send({ email, verificationCode: mailbox.get(email) ?? "" })).status, 201,
        "Submitting a delivered code does not depend on the address's email budget");
    }
    assert.equal(saved.length, APPLICATION_SOURCE_EMAIL_LIMIT);

    assert.equal((await applicant("198.51.100.7")({ email: "elsewhere@example.test" })).status, 202, "Another client address keeps its own budget");
    assert.equal((await applicant("2001:db8:7:8::1")({ email: "next-network@example.test" })).status, 202);
  });

  await withTrustedHeader(undefined, async () => {
    for (let index = 0; index <= APPLICATION_SOURCE_EMAIL_LIMIT; index += 1) {
      assert.equal((await applicant("203.0.113.9")({ email: `unbound-${index}@example.test` })).status, 202,
        "Without the binding only the browser and recipient limits apply");
    }
  });
});

test("the address budget sits between the browser and recipient email budgets", async () => {
  const secret = "source-budget-order-test";
  const limiter = countingLimiter();
  const sourceKey = (address: string) => applicationSourceKey(new Headers({ [HEADER]: address }), secret);
  await withTrustedHeader(HEADER, async () => {
    const office = sourceKey("198.51.100.9");
    assert.ok(office);
    for (let index = 0; index < 25; index += 1) {
      await limiter.consumeVerificationEmail(secret, "one-browser", office, `applicant-${index}@example.test`);
    }
    for (let index = APPLICATION_EMAIL_LIMIT; index < APPLICATION_SOURCE_EMAIL_LIMIT; index += 1) {
      assert.equal((await limiter.consumeVerificationEmail(secret, `fresh-${index}`, office, `office-${index}@example.test`)).accepted, true,
        "A browser over its own email budget does not spend its network's");
    }
    for (let index = 0; index < 40; index += 1) {
      assert.equal((await limiter.consumeVerificationEmail(secret, `flood-${index}`, office, "victim@example.test")).accepted, false);
    }
    const elsewhere = sourceKey("203.0.113.20");
    for (let index = 0; index < APPLICATION_EMAIL_LIMIT; index += 1) {
      assert.equal((await limiter.consumeVerificationEmail(secret, `victim-${index}`, elsewhere, "victim@example.test")).accepted, true,
        "Requests stopped at a throttled address do not spend the recipient's budget");
    }
  });
});

test("requests for a recipient at the limit do not spend the client address budget", async () => {
  const secret = "capped-recipient-test";
  const limiter = countingLimiter();
  const send = (browser: string, source: string, recipient: string) => limiter.consumeVerificationEmail(secret, browser, source, recipient);
  for (let index = 0; index < APPLICATION_EMAIL_LIMIT; index += 1) {
    assert.equal((await send(`first-${index}`, "first-network", "capped@example.test")).accepted, true);
  }
  for (let index = 0; index < APPLICATION_SOURCE_EMAIL_LIMIT; index += 1) {
    assert.equal((await send(`capped-${index}`, "office-network", "capped@example.test")).accepted, false);
  }
  for (let index = 0; index < APPLICATION_SOURCE_EMAIL_LIMIT; index += 1) {
    assert.equal((await send(`office-${index}`, "office-network", `office-${index}@example.test`)).accepted, true,
      "The network keeps its whole budget after thirty denied requests");
  }
  assert.equal((await send("one-more", "office-network", "one-more@example.test")).accepted, false);
});
