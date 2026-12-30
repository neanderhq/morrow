import { PasswordSettings } from "@/components/settings-parts";
import { SettingsSection } from "@/components/settings-section";

export default function PasswordPage() {
  return <SettingsSection title="Password"><PasswordSettings /></SettingsSection>;
}

export const metadata = { title: "Password" };
