import Link from "next/link";
import { and, eq, isNull } from "drizzle-orm";
import { InviteAcceptForm } from "../../../components/auth-forms";
import { AuthFrame, AuthLinks } from "../../../components/auth-frame";
import { Button } from "@/components/ui/button";
import { getDb } from "../../../server/db";
import { hashActionToken } from "../../../server/security";
import { invitations, workspaces } from "../../../server/schema";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invite] = await getDb().select({ email: invitations.email, role: invitations.role, expiresAt: invitations.expiresAt, workspaceName: workspaces.name })
    .from(invitations).innerJoin(workspaces, eq(invitations.workspaceId, workspaces.id)).where(and(
      eq(invitations.tokenHash, hashActionToken(token)), isNull(invitations.acceptedAt),
    )).limit(1);
  const valid = invite && invite.expiresAt.getTime() > Date.now();
  return <AuthFrame title={valid ? "You’re invited" : "Invitation unavailable"} description={valid ? `Create your account for ${invite.workspaceName}. Your role will be ${invite.role.replaceAll("_", " ")}.` : "This invitation has expired or has already been used. Invitation links are single-use and expire after seven days. Ask an Admin for a new link."}>{valid && <InviteAcceptForm token={token} email={invite.email} />}{valid ? <AuthLinks><Button asChild variant="ghost" className="min-h-11 w-full"><Link href="/login">Back to sign in</Link></Button></AuthLinks> : <Button asChild variant="secondary" className="min-h-11 w-full"><Link href="/login">Go to sign in</Link></Button>}</AuthFrame>;
}

export const metadata = { title: "Accept invitation" };
