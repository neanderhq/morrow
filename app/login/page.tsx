import { redirect } from "next/navigation";
import { LoginForm } from "../../components/auth-forms";
import { AuthFrame } from "../../components/auth-frame";
import { getMember } from "../../server/access";

export default async function LoginPage() {
  if (await getMember()) redirect("/dashboard");
  return <AuthFrame signIn title="Welcome back" description="Sign in to your company’s recruiting workspace."><LoginForm /></AuthFrame>;
}

export const metadata = { title: "Sign in" };
