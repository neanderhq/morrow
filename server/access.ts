import { and, eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { getSessionUserId } from "./auth";
import { getDb } from "./db";
import { memberships, user, workspaces } from "./schema";
import { canManageStaff, type StaffRole } from "./policy";

type StaffTransaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

export type ActiveMember = {
  userId: string;
  name: string;
  email: string;
  role: StaffRole;
  workspaceId: string;
  workspaceName: string;
  logoUpdatedAt: Date | null;
};

export async function getMember(requestHeaders?: Headers): Promise<ActiveMember | null> {
  const userId = await getSessionUserId(requestHeaders ?? await headers());
  if (!userId) return null;
  const db = getDb();
  const [member] = await db.select({
    userId: memberships.userId,
    name: user.name,
    email: user.email,
    role: memberships.role,
    workspaceId: memberships.workspaceId,
    workspaceName: workspaces.name,
    logoUpdatedAt: workspaces.logoUpdatedAt,
  }).from(memberships).innerJoin(workspaces, eq(memberships.workspaceId, workspaces.id)).innerJoin(user, eq(memberships.userId, user.id)).where(and(
    eq(memberships.userId, userId),
    eq(memberships.active, true),
  )).limit(1);
  return member ?? null;
}

export async function authorizeStaffMembershipChange(tx: StaffTransaction, actor: Pick<ActiveMember, "userId" | "workspaceId">) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('recruiting_admin_membership_changes'))`);
  const [membership] = await tx.select({ role: memberships.role }).from(memberships).where(and(
    eq(memberships.userId, actor.userId),
    eq(memberships.workspaceId, actor.workspaceId),
    eq(memberships.active, true),
  )).limit(1);
  if (!membership || !canManageStaff(membership.role)) {
    return { status: 403, error: "Admin access required." };
  }
  return null;
}

export async function hasWorkspace() {
  const [workspace] = await getDb().select({ id: workspaces.id }).from(workspaces).limit(1);
  return Boolean(workspace);
}
