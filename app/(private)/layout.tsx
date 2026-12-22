import { Sidebar, Drawer } from "@/components/family-sidebar";
import { Account } from "@/components/family-account";
import { BriefcaseBusiness as ProductIcon } from "lucide-react";

import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { LogoutButton } from "../../components/logout-button";
import { WorkspaceNavigation, Location } from "../../components/workspace-navigation";
import { getMember } from "../../server/access";

export default async function PrivateLayout({ children }: { children: ReactNode }) {
  const member = await getMember();
  if (!member) redirect("/login");

  const brand = <span><span data-ui="brand-mark" aria-hidden="true"><ProductIcon /></span><span data-ui="brand-name">Neander Recruiting</span></span>;
  const destinations = <WorkspaceNavigation isAdmin={member.role === "admin"} />;
  return <div className="min-h-screen flex">
    <Sidebar brand={brand}>{destinations}</Sidebar>
    <main className="min-w-0 flex-1"><header data-ui="shell-header"><Drawer brand={brand}>{destinations}</Drawer><Location />
        <Account name={member.name} email={member.email} detail={[member.workspaceName, member.role]}><LogoutButton /></Account>
      </header><div className="mx-auto w-full max-w-6xl p-4 md:p-6">{children}</div></main>
  </div>;
}
