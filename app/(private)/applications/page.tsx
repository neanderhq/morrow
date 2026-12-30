import { PageHeading } from "@/components/app-shell";
import { getMember } from "../../../server/access";
import { ApplicationsList } from "../../../components/applications-list";

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<{ job?: string; stage?: string; search?: string }> }) {
  const member = await getMember();
  if (!member) return null;
  const { job, stage, search } = await searchParams;
  return <>
    <PageHeading title="Applications" description="Search and filter applications for jobs you manage or are assigned to." />
    <div className="grid min-w-0 gap-6"><ApplicationsList jobId={job} stage={stage} search={search} /></div></>;
}

export const metadata = { title: "Applications" };
