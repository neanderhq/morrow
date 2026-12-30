import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { decryptActionToken } from "../server/security.ts";

process.env.BETTER_AUTH_SECRET ??= "publisher-test-secret";

const publisherEmail = "owner@example.test";
const appOrigin = "https://app.example.test";
const runtimeOrigin = "https://runtime.example.test";
const endpoint = runtimeOrigin + "/cloud/auth/first-publisher";
const tenant = "fixture-tenant";
const actions: Array<{ action: string; body: Record<string, unknown> }> = [];
let identity = { uid: "fixture-owner", email: publisherEmail, email_verified: true, firebase: { tenant } };
let workloadTokenAttempts = 0;

export class GoogleAuth {
  async getIdTokenClient() {
    workloadTokenAttempts++;
    throw new Error("Workload identity is unavailable in the fixture");
  }
}

export const authConfiguration = () => ({ tenantId: tenant });
export const tenantAuth = () => ({
  verifyIdToken: async (token: string, checkRevoked: boolean) => {
    assert.equal(token, "fixture-id-token");
    assert.equal(checkRevoked, true);
    return identity;
  },
});
export async function identityRequest(action: string, body: Record<string, unknown>) {
  actions.push({ action, body });
  return Response.json(action === "signInWithEmailLink" ? { idToken: "fixture-id-token" } : {});
}

test("first admin uses the mounted credential adapters and requires verified tenant identity", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "morrow-publisher-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const adapter = join(directory, "publisher.cjs");
  const preview = join(directory, "preview.cjs");
  const moduleUrl = new URL("../server/publisher.ts", import.meta.url).href;
  let useMountedAdapter = true;
  let adapterLoads = 0;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === moduleUrl && specifier === "./auth") {
        return { url: import.meta.url, shortCircuit: true };
      }
      if (specifier === "google-auth-library") {
        return { url: import.meta.url, shortCircuit: true };
      }
      if (specifier === "/run/secrets/publisher.cjs") {
        adapterLoads++;
        return nextResolve(useMountedAdapter ? adapter : join(directory, "unmounted.cjs"), context);
      }
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  t.afterEach(() => {
    assert.equal(workloadTokenAttempts, 0, "Publisher setup must never attempt a workload ID token");
  });
  const environment = {
    NEANDER_AUTH_CREDENTIAL_MODE: "app-pass",
    NEANDER_PUBLISHED_RUNTIME_URL: runtimeOrigin,
    NEANDER_AUTH_FIRST_PUBLISHER_URL: endpoint,
    NEANDER_PREVIEW_ACCOUNT_LINK_HELPER: preview,
  };
  const envKeys = [...Object.keys(environment), "MORROW_TEST_PREVIEW_OWNER"];
  const previousEnv = envKeys.map((key) => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of previousEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, environment);
  delete process.env.MORROW_TEST_PREVIEW_OWNER;
  const { enrollPublisher, sendPublisherLink } = await import("../server/publisher.ts");
  const sendLink = () => sendPublisherLink(publisherEmail, appOrigin);
  const enroll = () => enrollPublisher(publisherEmail, "fixture-password", "fixture-code");
  const unavailable = { status: 503 };

  await writeFile(adapter, `exports.requestFirstPublisher = async () => Response.json({ email: "${publisherEmail}" });`);
  await writeFile(preview, `exports.requestPreviewOwner = async () => process.env.MORROW_TEST_PREVIEW_OWNER ?? null;`);
  await t.test("fails closed when the mounted publisher adapter is missing", async () => {
    useMountedAdapter = false;
    await assert.rejects(sendLink, unavailable);
    useMountedAdapter = true;
    assert.equal(actions.length, 0);
  });

  await t.test("sends a link only for the mounted adapter's publisher", async () => {
    await sendPublisherLink("other@example.test", appOrigin);
    assert.equal(actions.length, 0);
    await sendLink();
    assert.equal(actions.length, 1);
    assert.equal(actions[0].action, "sendOobCode");
    // The address travels sealed, so the setup page can fill it in and nobody reads it on the way.
    const next = new URL(String(actions[0].body.continueUrl));
    assert.equal(next.origin + next.pathname, appOrigin + "/setup");
    assert.equal(decryptActionToken(next.searchParams.get("for") ?? ""), actions[0].body.email);
    assert.equal(decodeURIComponent(next.href).includes("@"), false);
    assert.equal(await enroll(), "fixture-owner");
    assert.deepEqual(actions.splice(0).map(({ action }) => action), ["sendOobCode", "signInWithEmailLink", "update"]);
  });

  await t.test("rejects invalid mode, origin or action before loading the adapter", async () => {
    const previousLoads = adapterLoads;
    delete process.env.NEANDER_AUTH_CREDENTIAL_MODE;
    await assert.rejects(sendLink, unavailable);
    process.env.NEANDER_AUTH_CREDENTIAL_MODE = "workload-token";
    await assert.rejects(sendLink, unavailable);
    process.env.NEANDER_AUTH_CREDENTIAL_MODE = "app-pass";
    for (const url of ["https://other.example.test/cloud/auth/first-publisher", runtimeOrigin + "/cloud/auth/account-link", endpoint + "?"]) {
      process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL = url;
      await assert.rejects(sendLink, unavailable);
    }
    process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL = endpoint;
    process.env.NEANDER_PUBLISHED_RUNTIME_URL = "http://runtime.example.test";
    await assert.rejects(sendLink, unavailable);
    process.env.NEANDER_PUBLISHED_RUNTIME_URL = runtimeOrigin;
    assert.equal(adapterLoads, previousLoads);
    assert.equal(actions.length, 0);
  });

  await t.test("refuses to update an identity that fails tenant verification", async () => {
    const verifiedIdentity = identity;
    for (const denied of [{ email_verified: false }, { firebase: { tenant: "other-tenant" } }, { email: "other@example.test" }]) {
      identity = { ...verifiedIdentity, ...denied };
      await assert.rejects(enroll, { status: 403 });
      assert.deepEqual(actions.splice(0).map(({ action }) => action), ["signInWithEmailLink"]);
    }
    identity = verifiedIdentity;
  });

  await t.test("uses the shared Preview owner only when the published endpoint is absent", async () => {
    delete process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
    await assert.rejects(enroll, unavailable);
    assert.equal(actions.length, 0);
    process.env.MORROW_TEST_PREVIEW_OWNER = publisherEmail;
    assert.equal(await enroll(), "fixture-owner");
    assert.deepEqual(actions.splice(0).map(({ action }) => action), ["signInWithEmailLink", "update"]);
    process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL = "";
    await assert.rejects(sendLink, unavailable);
    assert.equal(actions.length, 0);
  });
});
