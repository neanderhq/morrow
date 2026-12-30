import { eq } from "drizzle-orm";
import { getMember } from "../../../../server/access";
import { getDb } from "../../../../server/db";
import { forbidden, sameOrigin, unauthorized } from "../../../../server/http";
import { canManageStaff } from "../../../../server/policy";
import { auditEvents, workspaces } from "../../../../server/schema";
import { isLogo, MAX_LOGO_BYTES } from "../../../../server/workspace-logo";

/** Public, because careers pages, invitations and emails show it too. */
export async function GET() {
  const [workspace] = await getDb().select({ logo: workspaces.logo }).from(workspaces).limit(1);
  if (!workspace?.logo) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(workspace.logo), { headers: {
    "Content-Type": "image/png", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=86400",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  } });
}

async function change(request: Request, logo: Buffer | null) {
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  await getDb().transaction(async (tx) => {
    const now = new Date();
    await tx.update(workspaces).set({ logo, logoUpdatedAt: logo && now, updatedAt: now }).where(eq(workspaces.id, member.workspaceId));
    await tx.insert(auditEvents).values({ workspaceId: member.workspaceId, actorUserId: member.userId,
      action: logo ? "workspace.logo_changed" : "workspace.logo_removed", entityType: "workspace", entityId: member.workspaceId, details: {} });
  });
  return Response.json({ success: true });
}

export async function PUT(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const problem = () => Response.json({ error: "Choose a PNG or JPEG picture." }, { status: 400 });
  // Ask who it is before reading the file, and never read more than a logo may have.
  const member = await getMember(request.headers);
  if (!member) return unauthorized();
  if (!canManageStaff(member.role)) return forbidden();
  if (!(Number(request.headers.get("content-length")) <= MAX_LOGO_BYTES)) return problem();
  const reader = request.body?.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    size += part.value.length;
    if (size > MAX_LOGO_BYTES) return problem();
    parts.push(part.value);
  }
  const logo = Buffer.concat(parts);
  return isLogo(logo) ? change(request, logo) : problem();
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  return change(request, null);
}
