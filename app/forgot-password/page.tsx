import Link from "next/link";
import { ForgotPasswordForm } from "../../components/auth-forms";
import { AuthFrame, AuthLinks } from "../../components/auth-frame";
import { Button } from "@/components/ui/button";
import { emailConfig } from "../../server/rejection-provider";

export default function ForgotPasswordPage() {
  const emailOn = Boolean(emailConfig());
  return <AuthFrame title="Forgot your password?" description={emailOn
    ? "Enter your email address. We send you a link to choose a new password."
    : "This workspace cannot send email. Ask an admin of your workspace for a reset link. They create it under Settings, People."}>
    {emailOn && <ForgotPasswordForm />}
    <AuthLinks><Button asChild variant="ghost" className="min-h-11 w-full"><Link href="/login">Back to sign in</Link></Button></AuthLinks>
  </AuthFrame>;
}

export const metadata = { title: "Forgot password" };
