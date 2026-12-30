import { GeneralSettings } from "@/components/settings-parts";
import { SettingsSection } from "@/components/settings-section";
import { requireAdmin } from "../../../../server/admin-page";
import { logoPath } from "../../../../server/workspace-email";

export default async function GeneralPage() {
  const member = await requireAdmin();
  return <SettingsSection title="General" text="Changes are saved as you make them."><GeneralSettings name={member.workspaceName} logo={logoPath(member.logoUpdatedAt)} /></SettingsSection>;
}

export const metadata = { title: "General settings" };
