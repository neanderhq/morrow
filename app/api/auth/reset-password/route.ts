import { and, eq, gt, sql } from "drizzle-orm";
import { replaceManagedPassword } from "../../../../server/auth";
import { getDb } from "../../../../server/db";
import { sameOrigin } from "../../../../server/http";
import { hashActionToken, validPassword } from "../../../../server/security";
import { account, memberships, session, user, verification } from "../../../../server/schema";

const invalid = () => Response.json({ message: "Reset link is invalid or expired. Ask your Admin for a new one." }, { status: 400 });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ message: "Request origin was not accepted." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const password = typeof body?.newPassword === "string" ? body.newPassword : "";
  if (!validPassword(password)) return Response.json({ message: "Password must be at least 12 characters." }, { status: 400 });
  if (typeof body?.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.token)) return invalid();
  const id = hashActionToken(body.token);
  const db = getDb();
  const [pending] = await db.select({ staffId: verification.value }).from(verification).where(eq(verification.id, id)).limit(1);
  if (!pending) return invalid();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"morrow:staff-reset:" + pending.staffId}))`);
    const [claimed] = await tx.delete(verification).where(and(
      eq(verification.id, id), eq(verification.identifier, "morrow:staff-reset:" + pending.staffId),
      gt(verification.expiresAt, new Date()),
    )).returning({ staffId: verification.value });
    if (!claimed) return invalid();
    const [staff] = await tx.select({ id: user.id, name: user.name, email: user.email })
      .from(user).innerJoin(memberships, eq(memberships.userId, user.id))
      .where(and(eq(user.id, claimed.staffId), eq(memberships.active, true))).limit(1);
    if (!staff) return invalid();
    try {
      await replaceManagedPassword(staff, password);
    } catch {
      return Response.json({ message: "The password update could not be confirmed. Ask your Admin for a new reset link." }, { status: 503 });
    }
    await tx.delete(session).where(eq(session.userId, staff.id));
    await tx.update(account).set({ password: null }).where(and(eq(account.userId, staff.id), eq(account.providerId, "credential")));
    return Response.json({ success: true });
  });
}
