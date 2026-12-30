"use client";

import { LoaderCircle, BriefcaseBusiness, ClipboardList, LayoutDashboard, MailWarning, Settings, Users } from "lucide-react";
import { PageEnter } from "./motion";
import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { AppShell } from "./app-shell";
import { settingsSections } from "./settings-parts";
import { Toaster } from "./toast";
import { roleLabels, type StaffRole } from "../server/policy";

const navigation = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: BriefcaseBusiness },
  { href: "/applications", label: "Applications", icon: ClipboardList },
  { href: "/candidates", label: "Candidates", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
];

type Props = { userId: string; workspace: string; logo: string | null; role: StaffRole; name: string; email: string; emailOff?: boolean; children: ReactNode };

export function WorkspaceNavigation({ userId, workspace, logo, role, name, email, emailOff, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [destination, setDestination] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const current = navigation.find(item => pathname === item.href || pathname.startsWith(item.href + "/")) ?? navigation[0];
  const detail = current.href !== pathname;
  const inSettings = current.href === "/settings";
  const crumbs = [
    { label: inSettings ? "Manage" : "Workspace" },
    { label: current.label, href: current.href },
    ...(detail ? [{ label: inSettings ? settingsSections[pathname.split("/")[2]] ?? "Settings" : current.href === "/applications" ? "Application review" : "Candidate" }] : []),
  ];

  async function signOut() {
    setSigningOut(true);
    try {
      const response = await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (response.ok) {
        router.replace("/login");
        router.refresh();
      }
    } finally {
      setSigningOut(false);
    }
  }

  return <AppShell
    workspace={{ name: workspace, logo }}
    brand={{ name: "Neander Recruiting", href: "/dashboard", mark: <BriefcaseBusiness aria-hidden="true" /> }}
    groups={[{ caption: "Workspace", items: navigation.slice(0, 4) }]}
    manage={navigation.slice(4)}
    account={{ id: userId, name, email, role: roleLabels[role], signOut, signingOut }}
    current={pending ? destination : current.href}
    crumbs={crumbs}
    headerEnd={pending ? <LoaderCircle role="status" aria-label="Loading page" data-loader="spin" className="size-4 text-muted-foreground" /> : null}
    link={Link}
    onNavigate={(event, href) => {
      event.preventDefault();
      setDestination(href);
      startTransition(() => router.push(href));
    }}
  >
    {emailOff && pathname !== "/settings/email" && <p role="status" data-email-notice=""><MailWarning aria-hidden="true" /><span><strong>Email is off.</strong> Nobody gets an email from this workspace. <Link href="/settings/email">What to do</Link></span></p>}
    <Toaster />
    <PageEnter page={inSettings ? "/settings" : pathname}><div className="min-w-0">{children}</div></PageEnter>
  </AppShell>;
}
