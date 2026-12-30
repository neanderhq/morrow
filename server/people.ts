import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "./db";
import { interviews, invitations, memberships, user } from "./schema";
import { invitationLinksForAdmin } from "./security";

/** Everyone in the workspace, with the interviews still ahead of them, so nobody is turned off by surprise. */
export function listPeople(workspaceId: string) {
  return getDb().select({
    id: memberships.id, userId: user.id, name: user.name, email: user.email, role: memberships.role, active: memberships.active,
    bookedInterviews: sql<number>`(select count(*)::int from ${interviews} where ${interviews.workspaceId} = ${memberships.workspaceId}
      and ${interviews.interviewerId} = ${memberships.userId} and ${interviews.status} = 'scheduled' and ${interviews.scheduledAt} > now())`,
  }).from(memberships).innerJoin(user, eq(memberships.userId, user.id))
    .where(eq(memberships.workspaceId, workspaceId)).orderBy(asc(user.name));
}

/** Open and expired invitations. Only an open one has a link. */
export async function listInvitations(workspaceId: string, origin: string) {
  const rows = await getDb().select({
    id: invitations.id, email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt,
    encryptedToken: invitations.encryptedToken, sentAt: invitations.sentAt, emailStatus: invitations.emailStatus,
  }).from(invitations).where(and(eq(invitations.workspaceId, workspaceId), isNull(invitations.acceptedAt))).orderBy(desc(invitations.createdAt));
  return invitationLinksForAdmin(rows, origin).map((row) => {
    const expired = row.expiresAt.getTime() <= Date.now();
    return { ...row, expired, inviteUrl: expired ? null : row.inviteUrl };
  });
}
