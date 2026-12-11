import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { LogoutButton } from "../../components/logout-button";
import { WorkspaceNavigation } from "../../components/workspace-navigation";
import { getMember } from "../../server/access";

export default async function PrivateLayout({ children }: { children: ReactNode }) {
  const member = await getMember();
  if (!member) redirect("/login");

  return <div className="min-h-screen md:grid md:grid-cols-[250px_1fr]">
    <aside className="border-b bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r md:px-4 md:pb-6">
      <div className="flex h-14 items-center justify-between gap-3 px-4 md:px-2"><Link href="/dashboard" className="flex items-center gap-2 text-[15px] leading-5 font-semibold"><span aria-hidden="true" className="grid size-7 place-items-center rounded-md bg-brand-accent text-sm text-white">M</span>Morrow</Link><div className="md:hidden"><LogoutButton /></div></div>
      <div className="hidden min-w-0 border-b px-2 pb-4 pt-2 md:block"><p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{member.workspaceName}</p><p className="mt-1 text-xs text-muted-foreground">{member.role.charAt(0).toUpperCase() + member.role.slice(1).replaceAll("_", " ")} workspace</p></div>
      <WorkspaceNavigation isAdmin={member.role === "admin"} />
      <div className="mt-auto hidden min-w-0 pt-5 md:block"><div className="min-w-0 rounded-lg border bg-background p-3"><p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{member.name}</p><p className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">{member.email}</p><div className="mt-3"><LogoutButton /></div></div></div>
    </aside>
    <main className="min-w-0"><header className="hidden h-14 items-center justify-between gap-4 border-b px-6 md:flex"><div className="min-w-0"><p className="text-xs text-muted-foreground">Workspace</p><p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{member.workspaceName}</p></div><div className="flex min-w-0 flex-wrap items-center gap-3"><span className="max-w-48 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">{member.name}</span><LogoutButton /></div></header><div className="mx-auto w-full max-w-6xl p-4 md:p-6">{children}</div></main>
  </div>;
}
