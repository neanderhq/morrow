import { WorkspaceNavigation } from "@/components/workspace-navigation";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getMember } from "../../server/access";
import { emailConfig } from "../../server/rejection-provider";
import { logoPath } from "../../server/workspace-email";

export default async function PrivateLayout({ children }: { children: ReactNode }) {
  const member = await getMember();
  if (!member) redirect("/login");

  return <WorkspaceNavigation userId={member.userId} workspace={member.workspaceName} logo={logoPath(member.logoUpdatedAt)} name={member.name} role={member.role} email={member.email} emailOff={member.role === "admin" && !emailConfig()}>
    {children}
  </WorkspaceNavigation>;
}
