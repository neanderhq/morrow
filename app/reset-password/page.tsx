import Link from "next/link";
import { ResetPasswordForm } from "../../components/auth-forms";
import { AuthFrame, AuthLinks } from "../../components/auth-frame";
import { Button } from "@/components/ui/button";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <AuthFrame title="Choose a new password" description="The link works once and for one hour. All other devices are signed out."><ResetPasswordForm token={token} /><AuthLinks><Button asChild variant="ghost" className="min-h-11 w-full"><Link href="/forgot-password">Request a new link</Link></Button><Button asChild variant="ghost" className="min-h-11 w-full"><Link href="/login">Back to sign in</Link></Button></AuthLinks></AuthFrame>;
}

export const metadata = { title: "Reset password" };
