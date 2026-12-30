import { and, asc, count, eq, gt, inArray, isNull } from "drizzle-orm";
import { CalendarDays, ClipboardList } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeading } from "@/components/app-shell";
import { EmptyList } from "@/components/empty-list";
import { PersonCell } from "@/components/list-parts";
import { LocalTime } from "@/components/local-time";
import { SummaryNumbers } from "@/components/summary-numbers";
import { getMember } from "../../../server/access";
import { dashboardContent } from "../../../server/dashboard-content";
import { getDb } from "../../../server/db";
import { listApplications, listJobs } from "../../../server/lists";
import { getAccessibleApplicationJobIds } from "../../../server/recruiting";
import { applications, candidates, interviews, invitations, jobs, memberships, user } from "../../../server/schema";

export default async function DashboardPage() {
  const member = await getMember();
  if (!member) redirect("/login");
  const db = getDb(), admin = member.role === "admin", now = new Date();
  const jobIds = await getAccessibleApplicationJobIds(member);
  const ahead = and(eq(interviews.workspaceId, member.workspaceId), eq(interviews.status, "scheduled"), gt(interviews.scheduledAt, now),
    member.role === "interviewer" ? eq(interviews.interviewerId, member.userId) : undefined, jobIds === null ? undefined : inArray(applications.jobId, jobIds));
  const joined = and(eq(applications.workspaceId, interviews.workspaceId), eq(applications.id, interviews.applicationId));
  const [jobList, fresh, [{ total: booked }], next, [{ total: staffCount }], [{ total: waiting }]] = await Promise.all([
    listJobs(member), listApplications(member, { stages: ["applied"], page: 1 }),
    db.select({ total: count() }).from(interviews).innerJoin(applications, joined).where(ahead),
    db.select({ id: interviews.id, applicationId: applications.id, candidateId: candidates.id, applicant: applications.applicantName, candidate: candidates.name, jobTitle: jobs.title, startsAt: interviews.scheduledAt, interviewer: user.name })
      .from(interviews).innerJoin(applications, joined).innerJoin(candidates, eq(candidates.id, applications.candidateId)).innerJoin(jobs, eq(jobs.id, applications.jobId)).innerJoin(user, eq(user.id, interviews.interviewerId))
      .where(ahead).orderBy(asc(interviews.scheduledAt)).limit(5),
    db.select({ total: count() }).from(memberships).where(and(eq(memberships.workspaceId, member.workspaceId), eq(memberships.active, true))),
    db.select({ total: count() }).from(invitations).where(and(eq(invitations.workspaceId, member.workspaceId), isNull(invitations.acceptedAt), gt(invitations.expiresAt, now))),
  ]);
  const content = dashboardContent(member.role, { jobCount: jobList.length, staffCount });
  // Setting up is only on the page while something is left to set up.
  const setup = admin ? content.tasks.filter((task) => !task.complete) : [];
  return <>
    <PageHeading title={`Good to see you, ${member.name.split(" ")[0]}`} description={content.introduction} />
    <div className="grid min-w-0 gap-6">
      <SummaryNumbers label="At a glance" items={[
        { label: "Open jobs", value: jobList.filter((job) => job.state === "published").length }, { label: "New applications", value: fresh.total }, { label: "Interviews ahead", value: booked },
        ...(admin ? [{ label: "Invitations not accepted", value: waiting }] : []),
      ]} />
      {setup.length > 0 ? <section aria-labelledby="setup-title" className="grid gap-3"><h2 id="setup-title" className="text-base font-semibold">Set up your workspace</h2>
        <ul data-panel="" className="divide-y">{setup.map((task) => <li key={task.title}><Link href={task.href} className="grid gap-0.5 px-4 py-3 text-sm hover:bg-muted"><span className="font-medium">{task.title}</span><span className="text-muted-foreground">{task.description}</span></Link></li>)}</ul></section> : null}
      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <section aria-labelledby="new-title" className="grid min-w-0 grid-rows-[auto_1fr] gap-3"><div className="flex items-baseline justify-between gap-3"><h2 id="new-title" className="text-base font-semibold">New applications</h2>{fresh.total > 5 && <Link href="/applications?stage=applied" className="text-sm hover:underline">Show all {fresh.total}</Link>}</div>
          <div data-panel="">{fresh.applications.length ? <ul className="divide-y text-sm">{fresh.applications.slice(0, 5).map((item) => <li key={item.id}><Link href={`/applications/${item.id}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 hover:bg-muted"><PersonCell id={item.candidateId} label={item.applicantName} name={item.applicantName} detail={item.jobTitle} /><span className="shrink-0 text-muted-foreground"><LocalTime value={item.createdAt} day /></span></Link></li>)}</ul>
            : <EmptyList icon={ClipboardList} title="Nothing new" text="Applications nobody has moved on yet appear here." />}</div></section>
        <section aria-labelledby="next-title" className="grid min-w-0 grid-rows-[auto_1fr] gap-3"><h2 id="next-title" className="text-base font-semibold">{member.role === "interviewer" ? "Your next interviews" : "Next interviews"}</h2>
          <div data-panel="">{next.length ? <ul className="divide-y text-sm">{next.map((item) => { const name = item.applicant || item.candidate; return <li key={item.id}><Link href={`/applications/${item.applicationId}?tab=interviews`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 hover:bg-muted"><PersonCell id={item.candidateId} label={name} name={name} detail={member.role === "interviewer" ? item.jobTitle : `${item.jobTitle}, with ${item.interviewer}`} /><span className="shrink-0 text-muted-foreground"><LocalTime value={item.startsAt} /></span></Link></li>; })}</ul>
            : <EmptyList icon={CalendarDays} title="No interviews ahead" text="Interviews booked on an application appear here." />}</div></section>
      </div>
    </div>
  </>;
}

export const metadata = { title: "Dashboard" };
