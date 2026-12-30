import { and, eq, isNull } from "drizzle-orm";
import { getMember } from "../../../../server/access";
import { getDb } from "../../../../server/db";
import { forbidden, sameOrigin, unauthorized } from "../../../../server/http";
import { canManageStaff } from "../../../../server/policy";
import { isUuid } from "../../../../server/recruiting";
import { auditEvents, invitations } from "../../../../server/schema";

/** Cancels an open invitation. Its link stops working at once. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  const { id } = await context.params;
  const gone = () => Response.json({ error: "This invitation was already accepted or cancelled." }, { status: 404 });
  if (!isUuid(id)) return gone();
  const cancelled = await getDb().transaction(async (tx) => {
    const [invite] = await tx.delete(invitations).where(and(
      eq(invitations.id, id), eq(invitations.workspaceId, member.workspaceId), isNull(invitations.acceptedAt),
    )).returning({ email: invitations.email, role: invitations.role });
    if (invite) await tx.insert(auditEvents).values({
      workspaceId: member.workspaceId, actorUserId: member.userId, action: "staff.invitation_cancelled", entityType: "staff_invitation", entityId: id, details: invite,
    });
    return invite;
  });
  return cancelled ? Response.json({ success: true }) : gone();
}
