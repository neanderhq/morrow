import type { Metadata } from "next";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Download } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache, type ReactNode } from "react";
import { PageHeading } from "@/components/app-shell";
import { ApplicationInterviews } from "@/components/application-interviews";
import { ApplicationNotes } from "@/components/application-notes";
import { ApplicationRejectionEmail } from "@/components/application-rejection-email";
import { ApplicationScorecards } from "@/components/application-scorecards";
import { ApplicationStageSelect } from "@/components/application-stage";
import { ApplicationTabs } from "@/components/application-tabs";
import { LocalTime } from "@/components/local-time";
import { PageName } from "@/components/page-name";
import { SamePerson } from "@/components/same-person";
import { SidePanel } from "@/components/side-panel";
import { StageBadge } from "@/components/stage-badge";
import { Button } from "@/components/ui/button";
import { getMember } from "../../../../server/access";
import { getDb } from "../../../../server/db";
import { canChangeApplicationStage, canManageJobs, type ApplicationStage } from "../../../../server/policy";
import { canAccessApplication, isUuid } from "../../../../server/recruiting";
import { applicationStageHistory, applications, auditEvents, candidates, jobs, user } from "../../../../server/schema";
import { maybeSamePerson } from "../../../../server/same-person";
import { stageLabels } from "../../../../server/stages";

const load = cache(async (id: string) => {
  const member = await getMember();
  if (!member || !isUuid(id)) return null;
  const [application] = await getDb().select({
    id: applications.id, candidateId: applications.candidateId, stage: applications.stage, createdAt: applications.createdAt,
    jobId: applications.jobId, jobTitle: jobs.title, applicantName: applications.applicantName, applicantEmail: applications.applicantEmail, phone: applications.phone,
    portfolioUrl: applications.portfolioUrl, coverNote: applications.coverNote, resumeName: applications.resumeName, emailConfirmed: applications.emailConfirmed,
    candidateName: candidates.name, candidateEmail: candidates.email,
  }).from(applications).innerJoin(jobs, eq(applications.jobId, jobs.id)).innerJoin(candidates, eq(applications.candidateId, candidates.id))
    .where(and(eq(applications.workspaceId, member.workspaceId), eq(applications.id, id))).limit(1);
  if (!application || !await canAccessApplication(member, application.jobId)) return null;
  return { member, application, name: application.applicantName || application.candidateName, email: application.applicantEmail || application.candidateEmail };
});
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).id))?.name ?? "Not found" };
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div className="contents"><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd></div>;
}
const word = (stage: string) => stageLabels[stage as ApplicationStage] ?? stage;

export default async function ApplicationDetailPage({ params }: Props) {
  if (!await getMember()) redirect("/login");
  const { id } = await params;
  const found = await load(id);
  if (!found) notFound();
  const { member, application, name, email } = found;
  const actor = alias(user, "stage_actor");
  const history = await getDb().select({
    id: applicationStageHistory.id, fromStage: applicationStageHistory.fromStage, toStage: applicationStageHistory.toStage, createdAt: applicationStageHistory.createdAt, actorName: actor.name,
  }).from(applicationStageHistory).leftJoin(actor, eq(applicationStageHistory.actorUserId, actor.id))
    .where(and(eq(applicationStageHistory.workspaceId, member.workspaceId), eq(applicationStageHistory.applicationId, id))).orderBy(applicationStageHistory.createdAt);
  const [same, [repeated]] = await Promise.all([
    maybeSamePerson(member, application.candidateId, email),
    getDb().select({ createdAt: auditEvents.createdAt }).from(auditEvents)
      .where(and(eq(auditEvents.workspaceId, member.workspaceId), eq(auditEvents.entityId, id), eq(auditEvents.action, "application.repeated"))).orderBy(desc(auditEvents.createdAt)).limit(1),
  ]);
  const resume = `/api/applications/${id}/resume`;

  const overview = <div className="grid min-w-0 gap-6">
    <section className="grid gap-2"><h2 className="text-base font-semibold">Cover note</h2><p className="whitespace-pre-wrap leading-7 [overflow-wrap:anywhere]">{application.coverNote || <span className="text-muted-foreground">{name} did not write one.</span>}</p></section>
    <section className="grid gap-2"><h2 className="text-base font-semibold">History</h2>
      <ol data-panel="" className="divide-y text-sm">{history.toReversed().map((entry) => <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-3">
        <span className="[overflow-wrap:anywhere]">{entry.fromStage ? <>{entry.actorName ?? "Someone who left"} moved this from {word(entry.fromStage)} to <strong className="font-medium">{word(entry.toStage)}</strong></> : `${name} applied`}</span>
        <span className="text-muted-foreground"><LocalTime value={entry.createdAt} /></span>
      </li>)}</ol>
    </section>
  </div>;
  return <>
    <PageName name={name} />
    <PageHeading title={name} status={<StageBadge stage={application.stage} />} description={<>Applied for {application.jobTitle}</>}>
      <Button asChild variant="outline"><a href={resume}><Download />Download résumé</a></Button>
    </PageHeading>
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <ApplicationTabs tabs={[
        { key: "overview", label: "Overview", content: overview },
        { key: "notes", label: "Notes", content: <ApplicationNotes id={id} currentUserId={member.userId} isAdmin={member.role === "admin"} /> },
        { key: "interviews", label: "Interviews", content: <ApplicationInterviews id={id} name={name} /> },
        { key: "scorecards", label: "Scorecards", content: <ApplicationScorecards id={id} /> },
        ...(canManageJobs(member.role) ? [{ key: "email", label: "Rejection email", content: <ApplicationRejectionEmail id={id} name={name} /> }] : []),
      ]} />
      <SidePanel title="Details">
        <div className="grid gap-4 text-sm">
          <ApplicationStageSelect id={id} name={name} stage={application.stage as ApplicationStage} canChange={canChangeApplicationStage(member.role, true)} />
          <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-3">
            <Detail label="Job"><Link href={`/applications?job=${application.jobId}`} className="hover:underline">{application.jobTitle}</Link></Detail>
            <Detail label="Email">{email ? <a href={`mailto:${email}`} className="hover:underline">{email}</a> : "None"}{email && application.emailConfirmed === false && <span className="block text-muted-foreground">Not confirmed</span>}</Detail>
            {same.length > 0 && <Detail label="Same email"><SamePerson people={same} /><span className="block text-muted-foreground">May be the same person.</span></Detail>}
            {application.phone && <Detail label="Phone"><a href={`tel:${application.phone.replace(/[^+\d]/g, "")}`} className="hover:underline">{application.phone}</a></Detail>}
            {application.portfolioUrl && <Detail label="Link"><a href={application.portfolioUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">{application.portfolioUrl.replace(/^https?:\/\/(www\.)?/, "")}</a></Detail>}
            <Detail label="Résumé"><a href={resume} className="hover:underline">{application.resumeName || "Download"}</a></Detail>
            <Detail label="Received"><LocalTime value={application.createdAt} />{repeated && <span className="block text-muted-foreground">Someone applied again with this email on <LocalTime value={repeated.createdAt} day />. The first application stayed.</span>}</Detail>
            <Detail label="Candidate"><Link href={`/candidates/${application.candidateId}`} className="hover:underline">All applications</Link></Detail>
          </dl>
        </div>
      </SidePanel>
    </div>
  </>;
}
