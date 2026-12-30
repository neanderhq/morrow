import { AuditLog } from "@/components/audit-log";
import { SettingsSection } from "@/components/settings-section";
import { requireAdmin } from "../../../../server/admin-page";

export default async function ActivityPage() {
  await requireAdmin();
  return <SettingsSection title="Activity" text="What changed in this workspace, who did it and when."><div className="at-pack at-light"><AuditLog /></div></SettingsSection>;
}

export const metadata = { title: "Activity" };
