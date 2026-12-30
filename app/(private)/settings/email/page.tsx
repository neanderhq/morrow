import { EmailSettings } from "@/components/settings-parts";
import { SettingsSection } from "@/components/settings-section";
import { requireAdmin } from "../../../../server/admin-page";
import { emailConfig } from "../../../../server/rejection-provider";

export default async function EmailPage() {
  const member = await requireAdmin();
  return <SettingsSection title="Email"><EmailSettings from={emailConfig()?.from ?? null} own={member.email} /></SettingsSection>;
}

export const metadata = { title: "Email" };
