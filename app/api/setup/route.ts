import { eq, sql } from "drizzle-orm";
import { authenticateStaff, startSession } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { sameOrigin } from "../../../server/http";
import { enrollPublisher, PublisherSetupError, sendPublisherLink } from "../../../server/publisher";
import { validEmail, validPassword } from "../../../server/security";
import { memberships, user, workspaces } from "../../../server/schema";

export async function GET() {
  const [workspace] = await getDb().select({ id: workspaces.id }).from(workspaces).limit(1);
  return Response.json({ setupRequired: !workspace });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !sameOrigin(request)) return Response.json({ error: "Request origin was not accepted." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const value = (key: string) => typeof body?.[key] === "string" ? String(body[key]) : "";
  const email = value("email").trim().toLowerCase();
  if (!validEmail(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });

  try {
    if (value("action") === "send-link") {
      const [existing] = await getDb().select({ id: workspaces.id }).from(workspaces).limit(1);
      if (existing) throw completed();
      await sendPublisherLink(email, origin);
      return Response.json({ success: true });
    }

    const workspaceName = value("workspaceName").trim();
    const name = value("name").trim();
    const password = value("password");
    const code = value("code");
    if (!workspaceName || workspaceName.length > 120 || !name || name.length > 120) {
      return Response.json({ error: "Enter a workspace name and your name." }, { status: 400 });
    }
    if (!validPassword(password)) return Response.json({ error: "Use a password of 12 to 128 characters." }, { status: 400 });
    if (!code || code.length > 2048) throw new PublisherSetupError(401, "Open the sign-in link sent to your email.");
    const id = await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('recruiting_workspace_bootstrap'))`);
      const [existing] = await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.singletonKey, "primary")).limit(1);
      if (existing) throw completed();
      const id = await enrollPublisher(email, password, code);
      await tx.insert(user).values({ id, email, name, emailVerified: true });
      const [workspace] = await tx.insert(workspaces).values({ name: workspaceName }).returning({ id: workspaces.id });
      await tx.insert(memberships).values({ workspaceId: workspace.id, userId: id, role: "admin" });
      return id;
    });
    // The link and the new password proved who this is, so nobody signs in a second time.
    const token = await authenticateStaff({ id, email, name }, password).catch(() => null);
    if (!token) return Response.json({ success: true, signedIn: false }, { status: 201 });
    return Response.json({ success: true, signedIn: true }, { status: 201, headers: { "set-cookie": await startSession(id, token.auth_time), "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof PublisherSetupError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Could not finish setting up Neander Recruiting. Request a new sign-in link to try again." }, { status: 503 });
  }
}

function completed() {
  return new PublisherSetupError(409, "Workspace setup has already been completed. Sign in instead.");
}
