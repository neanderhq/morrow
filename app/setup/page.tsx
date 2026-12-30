import { redirect } from "next/navigation";
import { SetupForm } from "../../components/auth-forms";
import { AuthFrame } from "../../components/auth-frame";
import { hasWorkspace } from "../../server/access";

export const metadata = { title: "Set up workspace", referrer: "no-referrer" } as const;

export default async function SetupPage() {
  if (await hasWorkspace()) redirect("/login");
  return <AuthFrame title="Set up your workspace" description="Create your company workspace and its first Admin account. Use the email address you published with in Neander."><SetupForm /></AuthFrame>;
}
