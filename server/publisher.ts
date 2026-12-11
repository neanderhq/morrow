import { GoogleAuth } from "google-auth-library";
import { authConfiguration, identityRequest, tenantAuth } from "./auth";

const google = new GoogleAuth();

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
  if (!address) throw new PublisherSetupError(503, "Publish in Neander before setting up Morrow.");
  const url = URL.parse(address);
  const local = url?.protocol === "http:" && ["127.0.0.1", "host.docker.internal"].includes(url.hostname) && Boolean(authConfiguration().emulator);
  if (!url || (!local && url.protocol !== "https:") || url.pathname !== "/cloud/auth/first-publisher" ||
      url.username || url.password || url.search || url.hash) throw unavailable();
  let response: Response;
  try {
    const token = local ? undefined : await (await google.getIdTokenClient(url.href)).idTokenProvider.fetchIdToken(url.href);
    response = await fetch(url, { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : undefined,
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
  } catch { throw unavailable(); }
  if (response.status === 409) throw new PublisherSetupError(409, "The original publisher needs to verify their account in Neander.");
  if (!response.ok) throw unavailable();
  const body = await response.json().catch(() => null);
  if (typeof body?.email !== "string") throw unavailable();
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
