import { and, eq, or, sql } from "drizzle-orm";
import { getMember } from "../../../../../server/access";
import { getDb } from "../../../../../server/db";
import { forbidden, sameOrigin, unauthorized } from "../../../../../server/http";
import { createActionToken, hashActionToken } from "../../../../../server/security";
import { auditEvents, memberships, user, verification } from "../../../../../server/schema";
import { canManageStaff } from "../../../../../server/policy";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  const { id } = await context.params;
  const [target] = await getDb().select({ membershipId: memberships.id, userId: user.id, email: user.email, active: memberships.active })
    .from(memberships).innerJoin(user, eq(memberships.userId, user.id))
    .where(and(eq(memberships.id, id), eq(memberships.workspaceId, member.workspaceId))).limit(1);
  if (!target) return Response.json({ error: "Staff member not found." }, { status: 404 });
  if (!target.active) return Response.json({ error: "Reactivate this staff account before generating a password link." }, { status: 409 });
  const origin = process.env.BETTER_AUTH_URL || new URL(request.url).origin;
  const token = createActionToken();
  const identifier = "morrow:staff-reset:" + target.userId;
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${identifier}))`);
    await tx.delete(verification).where(and(eq(verification.value, target.userId), or(
      eq(verification.identifier, identifier), sql`${verification.identifier} like 'reset-password:%'`,
    )));
    await tx.insert(verification).values({
      id: hashActionToken(token), identifier, value: target.userId, expiresAt,
    });
    await tx.insert(auditEvents).values({
      workspaceId: member.workspaceId, actorUserId: member.userId, action: "staff.reset_link_created",
      entityType: "workspace_member", entityId: target.membershipId, details: { email: target.email },
    });
  });
  return Response.json({ resetUrl: new URL("/api/auth/reset-password/" + token, origin).href, expiresAt },
    { headers: { "Cache-Control": "private, no-store" } });
}
