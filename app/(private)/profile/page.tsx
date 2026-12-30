import { PageHeading } from "@/components/app-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileEditor } from "../../../components/auth-forms";
import { getMember } from "../../../server/access";

export default async function ProfilePage() {
  const member = await getMember();
  if (!member) return null;
  return <>
    <PageHeading title="Profile" description="Only you can view and update this profile." />
    <div className="grid gap-6"><Card className="max-w-2xl"><CardHeader><CardTitle>Personal details</CardTitle><CardDescription>Your role is managed by a workspace Admin.</CardDescription></CardHeader><CardContent><ProfileEditor initialName={member.name} email={member.email} role={member.role} /></CardContent></Card></div></>;
}

export const metadata = { title: "Profile" };
