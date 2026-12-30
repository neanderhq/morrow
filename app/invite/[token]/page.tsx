import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { InviteAcceptForm } from "../../../components/auth-forms";
import { AuthFrame, AuthLinks } from "../../../components/auth-frame";
import { Button } from "@/components/ui/button";
import { Company } from "@/components/company";
import { getDb } from "../../../server/db";
import { hashActionToken } from "../../../server/security";
import { roleLabels } from "../../../server/policy";
import { logoPath } from "../../../server/workspace-email";
import { invitations, workspaces } from "../../../server/schema";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite] = await getDb().select({ email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt, workspaceName: workspaces.name, logoUpdatedAt: workspaces.logoUpdatedAt })
    .from(invitations).innerJoin(workspaces, eq(invitations.workspaceId, workspaces.id)).where(and(
      eq(invitations.tokenHash, hashActionToken(token)), isNull(invitations.acceptedAt),
    )).limit(1);
  const valid = invite && invite.expiresAt.getTime() > Date.now();
  if (!valid) return <AuthFrame title="This invitation no longer works" description="It was used already, was cancelled or is older than seven days. Ask your admin to send it again.">
    <Button asChild variant="secondary" className="min-h-11 w-full"><Link href="/login">Go to sign in</Link></Button>
  </AuthFrame>;
  return <AuthFrame title={`Join ${invite.workspaceName}`} description={`Choose your name and password. Your role is ${roleLabels[invite.role]}.`}>
    <div className="mb-6"><Company name={invite.workspaceName} logo={logoPath(invite.logoUpdatedAt)} /></div>
    <InviteAcceptForm token={token} email={invite.email} />
    <AuthLinks><Button asChild variant="ghost" className="min-h-11 w-full"><Link href="/login">I already have an account</Link></Button></AuthLinks>
  </AuthFrame>;
}

export const metadata = { title: "Accept invitation" };
