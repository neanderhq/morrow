import { and, eq, gt, or, sql } from "drizzle-orm";
import { authenticateStaff, replaceManagedPassword, startSession } from "../../../../server/auth";
import { getDb } from "../../../../server/db";
import { sameOrigin } from "../../../../server/http";
import { hashActionToken, resetTokenKind, validPassword } from "../../../../server/security";
import { account, memberships, session, user, verification } from "../../../../server/schema";

const invalid = () => Response.json({ message: "This link was used already or is too old. Request a new one." }, { status: 400 });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({ message: "Request origin was not accepted." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const password = typeof body?.newPassword === "string" ? body.newPassword : "";
  if (!validPassword(password)) return Response.json({ message: "Password must be at least 12 characters." }, { status: 400 });
  const token = typeof body?.token === "string" ? body.token : "";
  const kind = resetTokenKind(token);
  if (!kind) return invalid();
  // An unexpired Better Auth reset issued before the cutover can still be
  // redeemed once. Both kinds now set the password through Firebase.
  const match = kind === "legacy" ? eq(verification.identifier, "reset-password:" + token)
    : eq(verification.id, hashActionToken(token));
  const db = getDb();
  const [pending] = await db.select({ id: verification.id, staffId: verification.value, identifier: verification.identifier })
    .from(verification).where(and(match, gt(verification.expiresAt, new Date()))).limit(1);
  if (!pending) return invalid();
  const managedIdentifier = "morrow:staff-reset:" + pending.staffId;
  if (kind === "managed" && pending.identifier !== managedIdentifier) return invalid();
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${managedIdentifier}))`);
    const [claimed] = await tx.delete(verification).where(and(
      eq(verification.id, pending.id), eq(verification.identifier, pending.identifier),
      eq(verification.value, pending.staffId), gt(verification.expiresAt, new Date()),
    )).returning({ staffId: verification.value });
    if (!claimed) return invalid();
    const [staff] = await tx.select({ id: user.id, name: user.name, email: user.email })
      .from(user).innerJoin(memberships, eq(memberships.userId, user.id))
      .where(and(eq(user.id, claimed.staffId), eq(memberships.active, true))).limit(1);
    if (!staff) return invalid();
    try {
      await replaceManagedPassword(staff, password);
    } catch {
      return Response.json({ message: "The password update could not be confirmed. Request a new link." }, { status: 503 });
    }
    await tx.delete(verification).where(and(eq(verification.value, staff.id), or(
      eq(verification.identifier, managedIdentifier), sql`${verification.identifier} like 'reset-password:%'`,
    )));
    await tx.delete(session).where(eq(session.userId, staff.id));
    await tx.update(account).set({ password: null }).where(and(eq(account.userId, staff.id), eq(account.providerId, "credential")));
    return staff;
  });
  if (result instanceof Response) return result;
  // The link proved who this is, so nobody types the new password twice.
  try {
    const token = await authenticateStaff(result, password);
    if (token) return Response.json({ success: true, signedIn: true }, { headers: { "set-cookie": await startSession(result.id, token.auth_time), "cache-control": "no-store" } });
  } catch { /* The password is saved. Signing in by hand still works. */ }
  return Response.json({ success: true, signedIn: false });
}
