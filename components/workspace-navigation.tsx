"use client";

import { LoaderCircle, BriefcaseBusiness, ClipboardList, LayoutDashboard, MailWarning, Settings, Users } from "lucide-react";
import { PageEnter } from "./motion";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { hasUnsaved } from "@/lib/unsaved";
import { AppShell } from "./app-shell";
import { useAsk } from "./ask";
import { usePageName } from "./page-name";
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

export function WorkspaceNavigation({ userId, workspace, logo, role, name: userName, email, emailOff, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [destination, setDestination] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const current = navigation.find(item => pathname === item.href || pathname.startsWith(item.href + "/")) ?? navigation[0];
  const detail = current.href !== pathname;
  const inSettings = current.href === "/settings";
  const name = usePageName(), query = useSearchParams().toString();
  const [ask, question] = useAsk();
  // The trail leads back to the list as it was left, with its search, filters and page.
  const [lists, setLists] = useState<Record<string, string>>({});
  if (!detail && !inSettings && (lists[current.href] ?? "") !== query) setLists({ ...lists, [current.href]: query });
  const list = detail && lists[current.href] ? `${current.href}?${lists[current.href]}` : current.href;
  function open(href: string) { setDestination(href.split("?")[0]); startTransition(() => router.push(href)); }
  // Links ask first while typed text is not saved. This runs before any link on the page does its own work.
  useEffect(() => {
    async function guard(event: MouseEvent) {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>("a[href]");
      if (!hasUnsaved() || !link || link.target || link.origin !== location.origin || link.pathname.startsWith("/api/") || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault(); event.stopPropagation();
      if (await ask({ title: "Leave without saving?", text: "What you typed on this page has not been saved.", action: "Leave", destructive: true })) open(link.pathname + link.search + link.hash);
    }
    document.addEventListener("click", guard, true);
    return () => document.removeEventListener("click", guard, true);
  });
  const crumbs = [
    { label: inSettings ? "Manage" : "Workspace" },
    { label: current.label, href: list },
    ...(detail ? [{ label: inSettings ? settingsSections[pathname.split("/")[2]] ?? "Settings" : name || (current.href === "/applications" ? "Application" : "Candidate") }] : []),
  ];

  async function signOut() {
    if (hasUnsaved() && !await ask({ title: "Sign out without saving?", text: "What you typed on this page has not been saved.", action: "Sign out", destructive: true })) return;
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
    account={{ id: userId, name: userName, email, role: roleLabels[role], signOut, signingOut }}
    current={pending ? destination : current.href}
    crumbs={crumbs}
    headerEnd={pending ? <LoaderCircle role="status" aria-label="Loading page" data-loader="spin" className="size-4 text-muted-foreground" /> : null}
    link={Link}
    onNavigate={(event, href) => {
      event.preventDefault();
      open(href);
    }}
  >
    {emailOff && pathname !== "/settings/email" && <p role="status" data-email-notice=""><MailWarning aria-hidden="true" /><span><strong>Email is off.</strong> Nobody gets an email from this workspace. <Link href="/settings/email">What to do</Link></span></p>}
    <Toaster />
    {question}
    <PageEnter page={inSettings ? "/settings" : pathname}><div className="min-w-0">{children}</div></PageEnter>
  </AppShell>;
}
