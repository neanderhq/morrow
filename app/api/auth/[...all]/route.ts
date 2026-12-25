import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { and, eq } from "drizzle-orm";
import { authenticateStaff, endSession, startSession } from "../../../../server/auth";
import { invalidLoginResponse } from "../../../../server/auth-feedback";
import { consumeRecruitingRequest } from "../../../../server/application-rate-limit";
import { trustedClientSource } from "../../../../server/client-source";
import { getDb } from "../../../../server/db";
import { sameOrigin } from "../../../../server/http";
import { validEmail, validPassword } from "../../../../server/policy";
import { resetTokenKind } from "../../../../server/security";
import { memberships, user } from "../../../../server/schema";

function authPath(request: Request) {
  return new URL(request.url).pathname.replace(/^\/api\/auth/, "").replace(/\/$/, "");
}

function denied() {
  return Response.json({ message: "This authentication action is not available." }, { status: 404 });
}

export async function GET(request: Request) {
  const match = /^\/reset-password\/([^/]+)$/.exec(authPath(request));
  const origin = process.env.BETTER_AUTH_URL;
  if (!origin || !match || !resetTokenKind(match[1])) return denied();
  const location = new URL("/reset-password", origin);
  location.searchParams.set("token", match[1]);
  return new Response(null, { status: 303, headers: { Location: location.href, "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ message: "Request origin was not accepted." }, { status: 403 });
  const path = authPath(request);
  if (path === "/sign-out") {
    return Response.json({ success: true }, { headers: { "set-cookie": await endSession(request.headers) } });
  }
  if (path !== "/sign-in/email") return denied();
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  try {
    // Without Neander's trusted client address this keeps the earlier X-Forwarded-For key.
    const forwarded = request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() ?? "";
    const source = trustedClientSource(request.headers) ?? (isIP(forwarded) ? forwarded : "unknown");
    const clientKey = createHash("sha256").update("morrow:staff-login:").update(source).digest("hex");
    const limit = await consumeRecruitingRequest(clientKey, 3, 10_000);
    if (!limit.accepted) {
      return Response.json({ message: "Too many sign-in attempts. Wait a few seconds and try again." }, {
        status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) },
      });
    }
    if (!validEmail(email) || !validPassword(password)) return invalidLoginResponse();
    const [staff] = await getDb().select({ id: user.id, name: user.name, email: user.email })
      .from(user).innerJoin(memberships, eq(memberships.userId, user.id))
      .where(and(eq(user.email, email), eq(memberships.active, true))).limit(1);
    if (!staff) return invalidLoginResponse();
    const token = await authenticateStaff(staff, password);
    if (!token) return invalidLoginResponse();
    return Response.json({ success: true }, {
      headers: { "set-cookie": await startSession(staff.id, token.auth_time), "cache-control": "no-store" },
    });
  } catch {
    return Response.json({ message: "Sign-in is temporarily unavailable. Try again shortly." }, { status: 503 });
  }
}
