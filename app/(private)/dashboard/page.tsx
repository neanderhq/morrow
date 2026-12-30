import { PageHeading } from "@/components/app-shell";
import { and, countDistinct, eq, sql } from "drizzle-orm";
import { ArrowUpRight, BriefcaseBusiness, CircleCheck, UserRoundPlus, Users } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getMember } from "../../../server/access";
import { dashboardContent } from "../../../server/dashboard-content";
import { getDb } from "../../../server/db";
import { canManageJobs } from "../../../server/policy";
import { invitations, jobAssignments, jobs, memberships } from "../../../server/schema";

export default async function DashboardPage() {
  const member = await getMember();
  if (!member) return null;
  const db = getDb();
  const isAdmin = member.role === "admin";
  const canSeeAllJobs = canManageJobs(member.role);
  const [{ count: jobCount }] = canSeeAllJobs
    ? await db.select({ count: sql<number>`count(*)::int` }).from(jobs).where(eq(jobs.workspaceId, member.workspaceId))
    : await db.select({ count: countDistinct(jobAssignments.jobId) }).from(jobAssignments)
      .where(and(eq(jobAssignments.workspaceId, member.workspaceId), eq(jobAssignments.userId, member.userId)));
  const [{ count: staffCount = 0 } = {}] = isAdmin
    ? await db.select({ count: sql<number>`count(*)::int` }).from(memberships)
      .where(and(eq(memberships.workspaceId, member.workspaceId), eq(memberships.active, true)))
    : [];
  const [{ count: pendingCount = 0 } = {}] = isAdmin
    ? await db.select({ count: sql<number>`count(*)::int` }).from(invitations)
      .where(and(eq(invitations.workspaceId, member.workspaceId), sql`${invitations.acceptedAt} is null`, sql`${invitations.expiresAt} > now()`))
    : [];
  const overview = [
    { label: canSeeAllJobs ? "Workspace jobs" : "Assigned jobs", href: "/jobs", value: jobCount, detail: canSeeAllJobs ? "Jobs in your workspace" : "Jobs assigned to you", icon: BriefcaseBusiness },
  ];
  if (isAdmin) overview.unshift(
    { label: "Active team members", href: "/settings/people", value: staffCount, detail: "People in this workspace", icon: Users },
    { label: "Pending invitations", href: "/settings/people#pending", value: pendingCount, detail: "Links awaiting acceptance", icon: UserRoundPlus },
  );
  const content = dashboardContent(member.role, { jobCount, staffCount });

  return <>
    <PageHeading title={`Good to see you, ${member.name.split(" ")[0]}`} description={content.introduction}>{isAdmin && <Button asChild><Link href="/settings/people"><UserRoundPlus />Invite teammate</Link></Button>}</PageHeading>
    <div className="grid min-w-0 gap-5">
    <section aria-label="Workspace overview" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{overview.map(({ href, label, value, detail, icon: Icon }) => <Link href={href} key={label} className="rounded-xl focus-visible:ring-2"><Card className="h-full py-0 transition-colors hover:bg-muted/50"><CardContent className="flex items-start justify-between p-4"><div><p className="text-sm text-muted-foreground">{label}</p><p className="mt-3 text-3xl font-semibold">{value}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div><span className="grid size-10 place-items-center rounded-lg bg-muted text-primary"><Icon className="size-5" /></span></CardContent></Card></Link>)}</section>
    <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]"><Card><CardHeader><CardTitle>Getting started</CardTitle><CardDescription>{content.taskDescription}</CardDescription></CardHeader><CardContent className="grid gap-4">{content.tasks.map((item) => <Link key={item.title} href={item.href} className="flex items-start gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/40"><CircleCheck className={`mt-0.5 size-5 shrink-0 ${item.complete ? "text-success" : "text-muted-foreground"}`} /><span className="min-w-0 flex-1"><span className="font-medium">{item.title}</span><span className="mt-1 block text-sm text-muted-foreground">{item.description}</span></span><ArrowUpRight className="size-4 shrink-0 text-muted-foreground" /></Link>)}</CardContent></Card><Card className="bg-muted/30"><CardHeader><CardTitle>{content.roleLabel}</CardTitle><CardDescription>Work together, with the right access for every role.</CardDescription></CardHeader><CardContent><p className="leading-7 text-muted-foreground">You’re signed in as <span className="font-medium capitalize text-foreground">{member.role.replaceAll("_", " ")}</span>. Staff access is managed by your workspace Admin. Applications and jobs stay within your role access.</p><Button asChild variant="link" className="mt-3 h-auto p-0"><Link href="/settings/profile">View your profile <ArrowUpRight /></Link></Button></CardContent></Card></section>
  </div></>;
}

export const metadata = { title: "Dashboard" };
