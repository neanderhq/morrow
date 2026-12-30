import { redirect } from "next/navigation";
import { ProfileSettings } from "@/components/settings-parts";
import { SettingsSection } from "@/components/settings-section";
import { getMember } from "../../../../server/access";
import { roleLabels } from "../../../../server/policy";

export default async function ProfilePage() {
  const member = await getMember();
  if (!member) redirect("/login");
  return <SettingsSection title="Profile" text="Changes are saved as you make them."><ProfileSettings name={member.name} email={member.email} role={roleLabels[member.role]} /></SettingsSection>;
}

export const metadata = { title: "Profile" };
