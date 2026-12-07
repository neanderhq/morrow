import { and, eq, gt, lte, sql } from "drizzle-orm";
import { enrollPassword, enrollmentId } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { sameOrigin } from "../../../server/http";
import { hashActionToken, validEmail, validPassword } from "../../../server/security";
import { memberships, user, verification, workspaces } from "../../../server/schema";

export async function GET() {
  const [workspace] = await getDb().select({ id: workspaces.id }).from(workspaces).limit(1);
  return Response.json({ setupRequired: !workspace });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const body = await request.json().catch(() => null) as { workspaceName?: string; name?: string; email?: string; password?: string; setupCode?: string } | null;
  const workspaceName = typeof body?.workspaceName === "string" ? body.workspaceName.trim() : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const setupCode = typeof body?.setupCode === "string" ? body.setupCode : "";
  if (!workspaceName || workspaceName.length > 120 || !name || name.length > 120 || !email || !validEmail(email)) {
    return Response.json({ error: "Enter a workspace name, your name, and a valid email address." }, { status: 400 });
  }
  if (!validPassword(password)) return Response.json({ error: "Password must be at least 12 characters." }, { status: 400 });

  try {
    const initialized = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('recruiting_workspace_bootstrap'))`);
      const [existing] = await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.singletonKey, "primary")).limit(1);
      if (existing) throw new Error("Workspace setup has already been completed. Sign in instead.");
      if (!/^[A-Za-z0-9_-]{43}$/.test(setupCode)) return false;
      // Provision a random 32-byte base64url code as a verification row with its
      // SHA-256 hex digest as ID, identifier morrow:workspace-setup, value primary,
      // and an expiry no more than 15 minutes after creation.
      const now = new Date();
      const [authorization] = await tx.delete(verification).where(and(
        eq(verification.id, hashActionToken(setupCode)),
        eq(verification.identifier, "morrow:workspace-setup"),
        lte(verification.createdAt, now),
        gt(verification.expiresAt, now),
        sql`${verification.expiresAt} <= ${verification.createdAt} + interval '15 minutes'`,
      )).returning({ id: verification.id });
      if (!authorization) return false;
      const identity = { id: enrollmentId("bootstrap", email), email, name };
      await enrollPassword(identity, password);
      await tx.insert(user).values(identity);
      const [workspace] = await tx.insert(workspaces).values({ name: workspaceName }).returning({ id: workspaces.id });
      await tx.insert(memberships).values({ workspaceId: workspace.id, userId: identity.id, role: "admin" });
      return true;
    });
    if (!initialized) return Response.json({ error: "Enter a valid workspace setup code from your deployment administrator." }, { status: 403 });
    return Response.json({ success: true, message: "Workspace created. Sign in with your new Admin account." }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error && error.message.includes("already been completed")
      ? error.message
      : "We could not create the account. Check that this email is not already registered and try again.";
    return Response.json({ error: message }, { status: 400 });
  }
}
