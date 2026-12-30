import { redirect } from "next/navigation";
import { JobManager } from "../../../components/job-manager";
import { getMember } from "../../../server/access";
import { knownStates, listAddress } from "../../../server/list-address";
import { jobPeople, listJobs } from "../../../server/lists";
import { canManageJobs } from "../../../server/policy";

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const { search, many } = listAddress(await searchParams);
  const canManage = canManageJobs(member.role);
  const [jobs, people] = await Promise.all([listJobs(member, { search, states: knownStates(many("status")) }), canManage ? jobPeople(member.workspaceId) : null]);
  return <JobManager jobs={jobs} people={people ?? { hiringManagers: [], interviewers: [] }} canManage={canManage} />;
}

export const metadata = { title: "Jobs" };
