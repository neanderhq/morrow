import { createHash, createHmac, randomBytes } from "node:crypto";
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getAuth as firebaseAuth } from "firebase-admin/auth";
import { and, eq, gt, isNotNull } from "drizzle-orm";
import { getDb } from "./db";
import { account, session, user } from "./schema";
import { verifyLegacyPassword } from "./legacy-password";
import { importTenantPasswordUser, TenantPasswordEnrollmentError } from "./tenant-password-enrollment";

type StaffIdentity = { id: string; email: string; name: string };
const sessionLifetime = 7 * 24 * 60 * 60;
const sessionCookieName = "morrow_session";

export function authConfiguration() {
  const projectId = process.env.NEANDER_AUTH_PROJECT_ID;
  const tenantId = process.env.NEANDER_AUTH_TENANT_ID;
  const apiKey = process.env.NEANDER_AUTH_API_KEY;
  if (!projectId || !tenantId || !apiKey) throw new Error("Managed authentication is unavailable.");
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (emulator) {
    if (!projectId.startsWith("demo-morrow-") || apiKey !== "morrow-fixture-key" ||
        !/^(127\.0\.0\.1|host\.docker\.internal):\d+$/.test(emulator)) {
      throw new Error("Invalid authentication fixture.");
    }
  }
  return { projectId, tenantId, apiKey, emulator };
}

export function tenantAuth() {
  const { projectId, tenantId } = authConfiguration();
  const name = "morrow-auth";
  const admin = getApps().find((app) => app.name === name) ??
    initializeApp({ projectId, credential: applicationDefault() }, name);
  return firebaseAuth(admin).tenantManager().authForTenant(tenantId);
}

function authErrorCode(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error ? error.code : null;
}

async function managedUser(uid: string) {
  try { return await tenantAuth().getUser(uid); }
  catch (error) {
    if (authErrorCode(error) === "auth/user-not-found") return null;
    throw error;
  }
}

export function identityRequest(action: string, body: Record<string, unknown>) {
  const { apiKey, tenantId, emulator } = authConfiguration();
  const host = "identitytoolkit.googleapis.com";
  const root = emulator ? `http://${emulator}/${host}` : `https://${host}`;
  return fetch(`${root}/v1/accounts:${action}?key=${encodeURIComponent(apiKey)}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, tenantId }), redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
}

async function verifyPassword(identity: StaffIdentity, password: string) {
  const response = await identityRequest("signInWithPassword", { email: identity.email, password, returnSecureToken: true });
  const body = await response.json();
  if (!response.ok) {
    const code = body.error?.message;
    if (["EMAIL_NOT_FOUND", "INVALID_PASSWORD", "INVALID_LOGIN_CREDENTIALS", "USER_DISABLED", "TOO_MANY_ATTEMPTS_TRY_LATER"].includes(code)) return null;
    throw new Error("Managed authentication is unavailable.");
  }
  const token = await tenantAuth().verifyIdToken(body.idToken);
  if (token.uid !== identity.id || token.email?.toLowerCase() !== identity.email) return null;
  return token;
}

export function enrollmentId(scope: string, email: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Workspace secret is unavailable.");
  return createHmac("sha256", secret).update(scope).update("\0").update(email).digest("hex");
}

export async function enrollPassword(identity: StaffIdentity, password: string) {
  const { projectId, tenantId, emulator } = authConfiguration();
  const enrollment = { uid: identity.id, email: identity.email, displayName: identity.name, password };
  try {
    if (emulator) {
      await tenantAuth().createUser(enrollment);
    } else {
      await importTenantPasswordUser({ projectId, tenantId }, enrollment, async () => {
        return (await applicationDefault().getAccessToken()).access_token;
      });
    }
  } catch (error) {
    if (!(error instanceof TenantPasswordEnrollmentError) &&
        !["auth/uid-already-exists", "auth/email-already-exists"].includes(String(authErrorCode(error)))) throw error;
  }
  // A native write can succeed before the response arrives or the local transaction commits.
  const token = await verifyPassword(identity, password);
  if (!token) throw new Error("The account could not be enrolled.");
  return token;
}

export async function authenticateStaff(identity: StaffIdentity, password: string) {
  const db = getDb();
  const token = await verifyPassword(identity, password);
  if (token) {
    await clearLegacyPassword(identity.id);
    return token;
  }
  const [legacy] = await db.select({ hash: account.password }).from(account).where(and(
    eq(account.userId, identity.id), eq(account.providerId, "credential"),
  )).limit(1);
  if (!legacy?.hash || !(await verifyLegacyPassword(legacy.hash, password)) || await managedUser(identity.id)) return null;
  const enrolled = await enrollPassword(identity, password);
  await clearLegacyPassword(identity.id);
  return enrolled;
}

function clearLegacyPassword(id: string) {
  return getDb().update(account).set({ password: null })
    .where(and(eq(account.userId, id), eq(account.providerId, "credential"), isNotNull(account.password)));
}

export async function replaceManagedPassword(identity: StaffIdentity, password: string) {
  const existing = await managedUser(identity.id);
  if (existing) {
    if (existing.email?.toLowerCase() !== identity.email) throw new Error("The staff identity does not match.");
    await tenantAuth().updateUser(identity.id, { password });
  } else await enrollPassword(identity, password);
}

function cookieToken(headers: Headers) {
  const cookie = headers.get("cookie")?.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(sessionCookieName + "="))?.slice(sessionCookieName.length + 1);
  return cookie && /^[A-Za-z0-9_-]{43}$/.test(cookie) ? cookie : null;
}

function sessionId(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function cookieHeader(token: string, maxAge: number) {
  const secure = process.env.BETTER_AUTH_URL?.startsWith("https:") ? "; Secure" : "";
  return `${sessionCookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function startSession(uid: string, authenticatedAt: number) {
  const token = randomBytes(32).toString("base64url");
  const id = sessionId(token);
  await getDb().insert(session).values({
    id, token: id, userId: uid,
    createdAt: new Date(authenticatedAt * 1000),
    expiresAt: new Date(Date.now() + sessionLifetime * 1000),
  });
  return cookieHeader(token, sessionLifetime);
}

export async function getSessionUserId(headers: Headers) {
  const token = cookieToken(headers);
  if (!token) return null;
  const [saved] = await getDb().select({
    userId: session.userId, login: session.createdAt, email: user.email,
  }).from(session).innerJoin(user, eq(user.id, session.userId))
    .where(and(eq(session.id, sessionId(token)), gt(session.expiresAt, new Date()))).limit(1);
  if (!saved) return null;
  const native = await managedUser(saved.userId);
  if (!native || native.disabled || native.email?.toLowerCase() !== saved.email) return null;
  if (native.tokensValidAfterTime && Date.parse(native.tokensValidAfterTime) > +saved.login) return null;
  return saved.userId;
}

export async function endSession(headers: Headers) {
  const token = cookieToken(headers);
  if (token) await getDb().delete(session).where(eq(session.id, sessionId(token)));
  return cookieHeader("", 0);
}
