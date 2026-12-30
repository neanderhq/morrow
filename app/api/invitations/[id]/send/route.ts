import { and, eq, isNull } from "drizzle-orm";
import { getMember } from "../../../../../server/access";
import { consumeRecruitingRequest } from "../../../../../server/application-rate-limit";
import { getDb } from "../../../../../server/db";
import { forbidden, sameOrigin, unauthorized } from "../../../../../server/http";
import { sendInvitation } from "../../../../../server/invitation-email";
import { canManageStaff } from "../../../../../server/policy";
import { isUuid } from "../../../../../server/recruiting";
import { auditEvents, invitations } from "../../../../../server/schema";
import { createActionToken, decryptActionToken, encryptActionToken, hashActionToken } from "../../../../../server/security";

/** Sends an open invitation again, for another seven days. An expired one gets a new link. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  const { id } = await context.params;
  const gone = () => Response.json({ error: "This invitation was already accepted or cancelled." }, { status: 404 });
  if (!isUuid(id)) return gone();
  const limit = await consumeRecruitingRequest(hashActionToken(`invitation-send:${id}`), 3, 10 * 60_000);
  if (!limit.accepted) return Response.json({ error: "This invitation was sent several times. Wait a few minutes." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });
  const invite = await getDb().transaction(async (tx) => {
    const [found] = await tx.select().from(invitations).where(and(
      eq(invitations.id, id), eq(invitations.workspaceId, member.workspaceId), isNull(invitations.acceptedAt),
    )).for("update").limit(1);
    if (!found) return null;
    // A link that still works keeps working, because someone may have it already.
    const token = found.encryptedToken && found.expiresAt.getTime() > Date.now() ? decryptActionToken(found.encryptedToken) : createActionToken();
    await tx.update(invitations).set({
      tokenHash: hashActionToken(token), encryptedToken: encryptActionToken(token), expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    }).where(eq(invitations.id, id));
    await tx.insert(auditEvents).values({
      workspaceId: member.workspaceId, actorUserId: member.userId, action: "staff.invitation_renewed", entityType: "staff_invitation", entityId: id,
      details: { email: found.email, role: found.role },
    });
    return { id, workspaceId: found.workspaceId, email: found.email, role: found.role, token };
  });
  if (!invite) return gone();
  return Response.json({ email: await sendInvitation(invite, { name: member.name, company: member.workspaceName }) });
}
