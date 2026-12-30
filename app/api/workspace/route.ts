import { eq } from "drizzle-orm";
import { getMember } from "../../../server/access";
import { getDb } from "../../../server/db";
import { forbidden, sameOrigin, unauthorized } from "../../../server/http";
import { canManageStaff } from "../../../server/policy";
import { auditEvents, workspaces } from "../../../server/schema";

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  const body = await request.json().catch(() => null) as { name?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 120) return Response.json({ error: "Enter a company name of up to 120 characters." }, { status: 400 });
  if (name !== member.workspaceName) await getDb().transaction(async (tx) => {
    await tx.update(workspaces).set({ name, updatedAt: new Date() }).where(eq(workspaces.id, member.workspaceId));
    await tx.insert(auditEvents).values({ workspaceId: member.workspaceId, actorUserId: member.userId, action: "workspace.renamed",
      entityType: "workspace", entityId: member.workspaceId, details: { from: member.workspaceName, to: name } });
  });
  return Response.json({ name });
}
