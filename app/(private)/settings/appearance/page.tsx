import { AppearanceSettings } from "@/components/settings-parts";
import { SettingsSection } from "@/components/settings-section";

export default function AppearancePage() {
  return <SettingsSection title="Appearance"><AppearanceSettings /></SettingsSection>;
}

export const metadata = { title: "Appearance" };
