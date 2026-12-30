import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { roleLabels, type StaffRole } from "./policy";
import { invitations } from "./schema";
import { sendWorkspaceEmail } from "./workspace-email";

/** Sends the invitation and remembers how that went, so the list can show it. */
export async function sendInvitation(invite: { id: string; workspaceId: string; email: string; role: StaffRole; token: string }, sender: { name: string; company: string }) {
  const origin = process.env.BETTER_AUTH_URL;
  if (!origin) return "failed" as const;
  const result = await sendWorkspaceEmail(invite.workspaceId, invite.email, {
    subject: `${sender.name} invited you to ${sender.company}`,
    body: `Hello,\n\n${sender.name} invited you to work on hiring at ${sender.company}. Your role is ${roleLabels[invite.role]}.\n\nChoose your name and password to start. The link works once and for seven days.`,
    action: { label: "Accept invitation", href: new URL(`/invite/${invite.token}`, origin).href },
  });
  await getDb().update(invitations).set({ emailStatus: result, ...(result === "sent" ? { sentAt: new Date() } : {}) }).where(eq(invitations.id, invite.id));
  return result;
}
