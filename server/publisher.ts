import { createRequire } from "node:module";
import { authConfiguration, identityRequest, tenantAuth } from "./auth";
import { validEmail } from "./policy.ts";
import { encryptActionToken } from "./security.ts";

const requireRuntime = createRequire(`${process.cwd()}/package.json`);
const firstPublisherPath = "/cloud/auth/first-publisher";
const publisherAdapter = "/run/secrets/publisher.cjs";

export class PublisherSetupError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function unavailable() {
  return new PublisherSetupError(503, "Publisher verification is temporarily unavailable. Try again in a moment.");
}

async function publishedPublisherEmail(address: string): Promise<unknown> {
  const endpoint = URL.parse(address);
  const runtime = URL.parse(process.env.NEANDER_PUBLISHED_RUNTIME_URL ?? "");
  if (process.env.NEANDER_AUTH_CREDENTIAL_MODE !== "app-pass" ||
      !runtime || runtime.protocol !== "https:" || runtime.href !== `${runtime.origin}/` ||
      endpoint?.href !== `${runtime.origin}${firstPublisherPath}`) throw unavailable();

  let response: Response;
  try {
    const adapter = requireRuntime(publisherAdapter);
    response = await adapter.requestFirstPublisher();
  } catch { throw unavailable(); }
  if (response.status === 409) throw new PublisherSetupError(409, "The original publisher needs to verify their account in Neander.");
  if (!response.ok) throw unavailable();
  const body = await response.json().catch(() => null);
  return body?.email;
}

async function previewOwnerEmail(): Promise<unknown> {
  const helper = process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER;
  if (!helper?.startsWith("/")) throw unavailable();
  try {
    return await requireRuntime(helper).requestPreviewOwner();
  } catch { throw unavailable(); }
}

async function firstPublisherEmail() {
  const address = process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
  const result = address === undefined ? await previewOwnerEmail() : await publishedPublisherEmail(address);
  const email = typeof result === "string" ? result.trim().toLowerCase() : "";
  if (!validEmail(email)) throw unavailable();
  return email;
}

async function providerRequest(action: string, body: Record<string, unknown>) {
  const response = await identityRequest(action, body).catch(() => { throw unavailable(); });
  if (response.status >= 500) throw unavailable();
  return response;
}

export async function sendPublisherLink(email: string, origin: string) {
  if (email !== await firstPublisherEmail()) return;
  const sent = await providerRequest("sendOobCode", {
    email, requestType: "EMAIL_SIGNIN", continueUrl: new URL(`/setup?for=${encryptActionToken(email)}`, origin).href, canHandleCodeInApp: true,
  });
  if (!sent.ok) throw unavailable();
}

export async function enrollPublisher(email: string, password: string, code: string) {
  const usePublisherEmail = () => new PublisherSetupError(403, "Use the email address you published with in Neander.");
  if (email !== await firstPublisherEmail()) throw usePublisherEmail();
  const signedIn = await providerRequest("signInWithEmailLink", { email, oobCode: code });
  if (!signedIn.ok) throw new PublisherSetupError(401, "This sign-in link is invalid or expired. Request a new link.");
  const body = await signedIn.json().catch(() => null);
  if (typeof body?.idToken !== "string") throw unavailable();
  const token = await tenantAuth().verifyIdToken(body.idToken, true).catch(() => { throw unavailable(); });
  if (token.email?.toLowerCase() !== email || !token.email_verified || token.firebase.tenant !== authConfiguration().tenantId) {
    throw usePublisherEmail();
  }
  const updated = await providerRequest("update", { idToken: body.idToken, password, returnSecureToken: true });
  if (!updated.ok) throw new PublisherSetupError(401, "Request a new sign-in link to finish setting up Neander Recruiting.");
  return token.uid;
}
