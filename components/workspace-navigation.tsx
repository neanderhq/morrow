"use client";

import { LoaderCircle, BriefcaseBusiness, ClipboardList, LayoutDashboard, MailWarning, ScrollText, Users, UserRound, UserRoundCog } from "lucide-react";
import { PageEnter } from "./motion";
import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { AppShell } from "./app-shell";

const navigation = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: BriefcaseBusiness },
  { href: "/applications", label: "Applications", icon: ClipboardList },
  { href: "/candidates", label: "Candidates", icon: Users },
  { href: "/staff", label: "Staff", icon: UserRoundCog, adminOnly: true },
  { href: "/audit", label: "Audit", icon: ScrollText, adminOnly: true },
  { href: "/profile", label: "Profile", icon: UserRound },
];

type Props = { userId: string; workspace: string; role: string; name: string; email: string; emailOff?: boolean; children: ReactNode };

export function WorkspaceNavigation({ userId, workspace, role, name, email, emailOff, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [destination, setDestination] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const current = navigation.find(item => pathname === item.href || pathname.startsWith(item.href + "/")) ?? navigation[0];
  const detail = current.href !== pathname;
  const crumbs = [
    { label: current.adminOnly || current.href === "/profile" ? "Manage" : "Workspace" },
    { label: current.label, href: current.href },
    ...(detail ? [{ label: current.href === "/applications" ? "Application review" : "Candidate" }] : []),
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
    workspace={{ name: workspace }}
    brand={{ name: "Neander Recruiting", href: "/dashboard", mark: <BriefcaseBusiness aria-hidden="true" /> }}
    groups={[{ caption: "Workspace", items: navigation.slice(0, 4) }]}
    manage={navigation.slice(4).filter(item => !item.adminOnly || role === "admin")}
    account={{ id: userId, name, email, role: role.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase()), signOut, signingOut, page: { href: "/profile", label: "Profile" } }}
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
    {emailOff && <p role="status" data-email-notice=""><MailWarning aria-hidden="true" /><span><strong>Email is off.</strong> Nobody gets an email from this workspace. People can still apply. Copy invitation and password links yourself and send them another way.</span></p>}
    <PageEnter page={pathname}><div className="min-w-0">{children}</div></PageEnter>
  </AppShell>;
}
