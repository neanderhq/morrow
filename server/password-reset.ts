import { and, eq, or, sql } from "drizzle-orm";
import type { WorkspaceTransaction } from "./application-workspace";
import { verification } from "./schema";
import { createActionToken, hashActionToken } from "./security";

/** Makes a link that works once, for one hour. It replaces every earlier link of this person. */
export async function createResetLink(tx: WorkspaceTransaction, userId: string, origin: string) {
  const token = createActionToken();
  const identifier = "morrow:staff-reset:" + userId;
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${identifier}))`);
  await tx.delete(verification).where(and(eq(verification.value, userId), or(
    eq(verification.identifier, identifier), sql`${verification.identifier} like 'reset-password:%'`,
  )));
  await tx.insert(verification).values({ id: hashActionToken(token), identifier, value: userId, expiresAt });
  return { resetUrl: new URL("/api/auth/reset-password/" + token, origin).href, expiresAt };
}
