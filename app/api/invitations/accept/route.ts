import { and, eq, isNull } from "drizzle-orm";
import { enrollPassword, enrollmentId, startSession } from "../../../../server/auth";
import { getDb } from "../../../../server/db";
import { sameOrigin } from "../../../../server/http";
import { hashActionToken, validPassword } from "../../../../server/security";
import { auditEvents, invitations, memberships, user } from "../../../../server/schema";

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const body = await request.json().catch(() => null) as { token?: string; name?: string; password?: string } | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (token.length < 32 || !name || name.length > 120) return Response.json({ error: "This invitation is invalid or incomplete." }, { status: 400 });
  if (!validPassword(password)) return Response.json({ error: "Password must be at least 12 characters." }, { status: 400 });
  try {
    const db = getDb();
    const joined = await db.transaction(async (tx) => {
      const [invite] = await tx.select().from(invitations).where(and(
        eq(invitations.tokenHash, hashActionToken(token)),
        isNull(invitations.acceptedAt),
      )).for("update").limit(1);
      if (!invite || invite.expiresAt.getTime() < Date.now()) throw new Error("This invitation has expired or was already used. Ask your admin to send it again.");
      const identity = { id: enrollmentId(invite.id, invite.email), email: invite.email, name };
      const signedIn = await enrollPassword(identity, password);
      await tx.insert(user).values(identity);
      const [membership] = await tx.insert(memberships).values({ workspaceId: invite.workspaceId, userId: identity.id, role: invite.role }).returning({ id: memberships.id });
      await tx.insert(auditEvents).values({
        workspaceId: invite.workspaceId,
        actorUserId: identity.id,
        action: "staff.invitation_accepted",
        entityType: "workspace_member",
        entityId: membership.id,
        details: { email: invite.email, role: invite.role },
      });
      await tx.update(invitations).set({ acceptedAt: new Date() }).where(eq(invitations.id, invite.id));
      return { id: identity.id, authenticatedAt: signedIn.auth_time };
    });
    return Response.json({ success: true }, { status: 201, headers: { "set-cookie": await startSession(joined.id, joined.authenticatedAt), "cache-control": "no-store" } });
  } catch (error) {
    const expired = error instanceof Error && error.message.startsWith("This invitation has expired");
    return Response.json({ error: expired ? error.message : "The invitation could not be accepted. Check the link or ask your admin for help." }, { status: 400 });
  }
}
