import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { plainEmail, renderEmail } from "./email-template";
import { emailConfig, sendManagedEmail } from "./rejection-provider";
import { workspaces } from "./schema";

export type EmailResult = "sent" | "failed" | "off";

/** The address of the logo. It changes with every new logo, so nobody sees an old copy. */
export function logoPath(updatedAt: Date | null) {
  return updatedAt ? `/api/workspace/logo?v=${updatedAt.getTime()}` : null;
}

/** The full address, for emails. */
export function workspaceLogoUrl(updatedAt: Date | null) {
  const path = logoPath(updatedAt), origin = process.env.BETTER_AUTH_URL;
  return path && origin ? new URL(path, origin).href : null;
}

/** Sends one email in the name of the company and says whether the mail service took it. */
export async function sendWorkspaceEmail(workspaceId: string, recipient: string, message: {
  subject: string; body: string; action?: { label: string; href: string };
}): Promise<EmailResult> {
  const config = emailConfig();
  if (!config) return "off";
  const [workspace] = await getDb().select({ name: workspaces.name, logoUpdatedAt: workspaces.logoUpdatedAt })
    .from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!workspace) return "failed";
  const result = await sendManagedEmail(config, {
    sender: config.from, recipient, subject: message.subject, body: plainEmail(message),
    htmlBody: renderEmail({ company: workspace.name, logoUrl: workspaceLogoUrl(workspace.logoUpdatedAt), ...message }),
  }, { Name: "MorrowEmail", Value: randomUUID() });
  if (result.status !== "accepted") console.error("An email was not confirmed as sent:", result.status);
  return result.status === "accepted" ? "sent" : "failed";
}
