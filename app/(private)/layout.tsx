import { WorkspaceNavigation } from "@/components/workspace-navigation";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getMember } from "../../server/access";

export default async function PrivateLayout({ children }: { children: ReactNode }) {
  const member = await getMember();
  if (!member) redirect("/login");

  return <WorkspaceNavigation userId={member.userId} workspace={member.workspaceName} name={member.name} role={member.role} email={member.email}>
    {children}
  </WorkspaceNavigation>;
}
