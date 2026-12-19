import { createRequire } from "node:module";
import { isAbsolute } from "node:path";
import { authConfiguration, identityRequest, tenantAuth } from "./auth";

const requireRuntime = createRequire("/run/secrets/package.json");
const publisherPath = "/cloud/auth/first-publisher";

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

async function firstPublisherEmail() {
  const address = process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL;
  const mode = process.env.NEANDER_AUTH_CREDENTIAL_MODE;
  if (!address && !mode) {
    const helper = process.env.NEANDER_PREVIEW_ACCOUNT_LINK_HELPER;
    if (!helper || !isAbsolute(helper)) throw new PublisherSetupError(503, "Publish in Neander before setting up Morrow.");
    let owner: unknown;
    try { owner = await requireRuntime(helper).requestPreviewOwner(); } catch { throw unavailable(); }
    if (owner === null) throw new PublisherSetupError(409, "The original publisher needs to verify their account in Neander.");
    if (typeof owner !== "string" || !owner.trim()) throw unavailable();
    return owner;
  }
  const url = URL.parse(address ?? "");
  const local = mode === undefined && url?.protocol === "http:" && ["127.0.0.1", "host.docker.internal"].includes(url.hostname)
    && Boolean(authConfiguration().emulator);
  if (!url || url.pathname !== publisherPath || url.username || url.password || url.search || url.hash) throw unavailable();
  if (!local) {
    const runtime = URL.parse(process.env.NEANDER_PUBLISHED_RUNTIME_URL ?? "");
    if (mode !== "app-pass" || runtime?.protocol !== "https:" || runtime.href !== `${runtime.origin}/` ||
        url.href !== new URL(publisherPath, runtime).href) throw unavailable();
  }
  let response: Response;
  try {
    response = local
      ? await fetch(url, { method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) })
      : await requireRuntime("./publisher.cjs").requestFirstPublisher();
  } catch { throw unavailable(); }
  if (response.status === 409) throw new PublisherSetupError(409, "The original publisher needs to verify their account in Neander.");
  if (!response.ok) throw unavailable();
  const body = await response.json().catch(() => null);
  if (typeof body?.email !== "string" || !body.email.trim()) throw unavailable();
  return body.email as string;
}

async function providerRequest(action: string, body: Record<string, unknown>) {
  const response = await identityRequest(action, body).catch(() => { throw unavailable(); });
  if (response.status >= 500) throw unavailable();
  return response;
}

export async function sendPublisherLink(email: string, origin: string) {
  if (email !== await firstPublisherEmail()) return;
  const sent = await providerRequest("sendOobCode", {
    email, requestType: "EMAIL_SIGNIN", continueUrl: new URL("/setup", origin).href, canHandleCodeInApp: true,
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
  if (!updated.ok) throw new PublisherSetupError(401, "Request a new sign-in link to finish setting up Morrow.");
  return token.uid;
}
