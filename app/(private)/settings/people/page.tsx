import { PeopleManager } from "@/components/people-manager";
import { ShowRow } from "@/components/settings-parts";
import { SettingsSection } from "@/components/settings-section";
import { requireAdmin } from "../../../../server/admin-page";
import { listInvitations, listPeople } from "../../../../server/people";
import { emailConfig } from "../../../../server/rejection-provider";

export default async function PeoplePage() {
  const member = await requireAdmin();
  const [people, invitations] = await Promise.all([listPeople(member.workspaceId), listInvitations(member.workspaceId, process.env.BETTER_AUTH_URL ?? "")]);
  return <SettingsSection title="People" text="Who works here, and what each person may do."><PeopleManager people={people} invitations={invitations} emailOn={Boolean(emailConfig())} currentUserId={member.userId} /><ShowRow /></SettingsSection>;
}

export const metadata = { title: "People" };
