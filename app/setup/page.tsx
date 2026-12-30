import { redirect } from "next/navigation";
import { SetupForm } from "../../components/auth-forms";
import { AuthFrame } from "../../components/auth-frame";
import { hasWorkspace } from "../../server/access";
import { decryptActionToken } from "../../server/security";

export const metadata = { title: "Set up workspace", referrer: "no-referrer" } as const;

/** The link carries the address in a sealed form, so it is filled in on any device and unreadable in between. */
function invitedEmail(sealed: unknown) {
  try { return typeof sealed === "string" ? decryptActionToken(sealed) : ""; } catch { return ""; }
}

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ for?: string }> }) {
  const email = invitedEmail((await searchParams).for);
  if (await hasWorkspace()) redirect("/login");
  return <AuthFrame title="Set up your workspace" description="Create your company workspace and its first Admin account. Use the email address you published with in Neander."><SetupForm email={email} /></AuthFrame>;
}
