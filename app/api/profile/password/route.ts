import { eq } from "drizzle-orm";
import { getMember } from "../../../../server/access";
import { consumeRecruitingRequest } from "../../../../server/application-rate-limit";
import { authenticateStaff, replaceManagedPassword, startSession } from "../../../../server/auth";
import { getDb } from "../../../../server/db";
import { sameOrigin, unauthorized } from "../../../../server/http";
import { auditEvents, memberships, session } from "../../../../server/schema";
import { hashActionToken, validPassword } from "../../../../server/security";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  const body = await request.json().catch(() => null) as { current?: unknown; next?: unknown } | null;
  const current = typeof body?.current === "string" ? body.current : "", next = typeof body?.next === "string" ? body.next : "";
  if (!current || current.length > 128) return Response.json({ field: "current", error: "Enter your current password." }, { status: 400 });
  if (!validPassword(next)) return Response.json({ field: "next", error: "Use 12 to 128 characters." }, { status: 400 });
  if (next === current) return Response.json({ field: "next", error: "Choose a password you do not use now." }, { status: 400 });
  const limit = await consumeRecruitingRequest(hashActionToken(`change-password:${member.userId}`), 5, 10 * 60_000);
  if (!limit.accepted) return Response.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  const identity = { id: member.userId, email: member.email, name: member.name };
  try {
    if (!await authenticateStaff(identity, current)) return Response.json({ field: "current", error: "This is not your current password." }, { status: 400 });
    await replaceManagedPassword(identity, next);
    const db = getDb();
    await db.delete(session).where(eq(session.userId, member.userId));
    const [membership] = await db.select({ id: memberships.id }).from(memberships).where(eq(memberships.userId, member.userId)).limit(1);
    await db.insert(auditEvents).values({ workspaceId: member.workspaceId, actorUserId: member.userId, action: "staff.password_changed",
      entityType: "workspace_member", entityId: membership?.id ?? null, details: {} });
    // Every other device is signed out. This one goes on with a fresh session.
    const token = await authenticateStaff(identity, next);
    if (!token) throw new Error("The new password was not accepted.");
    return Response.json({ success: true }, { headers: { "set-cookie": await startSession(member.userId, token.auth_time), "cache-control": "no-store" } });
  } catch (error) {
    console.error("Unable to change a password", error instanceof Error ? error.message : "");
    return Response.json({ error: "The password could not be changed. Try again in a moment." }, { status: 503 });
  }
}
