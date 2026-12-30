import { ActivityLog } from "@/components/activity-log";
import { SettingsSection } from "@/components/settings-section";
import { listActivity } from "../../../../server/activity";
import { requireAdmin } from "../../../../server/admin-page";
import { auditPageSize, parseAuditFilters } from "../../../../server/audit";

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const member = await requireAdmin();
  const asked = new URLSearchParams(Object.entries(await searchParams).flatMap(([key, value]) => typeof value === "string" ? [[key, value]] : []));
  const parsed = parseAuditFilters(asked);
  // An address that makes no sense shows everything and says why.
  const fallback = parseAuditFilters(new URLSearchParams());
  const filters = parsed.ok ? parsed.filters : fallback.ok ? fallback.filters : null;
  if (!filters) return null;
  return <SettingsSection title="Activity" text="What changed in this workspace, who did it and when.">
    <ActivityLog {...await listActivity(member, filters)} pageSize={auditPageSize} problem={parsed.ok ? "" : parsed.error} />
  </SettingsSection>;
}

export const metadata = { title: "Activity" };
