import { redirect } from "next/navigation";
import { PageHeading } from "@/components/app-shell";
import { ApplicationsList } from "../../../components/applications-list";
import { getMember } from "../../../server/access";
import { knownStages, listAddress } from "../../../server/list-address";
import { listApplications, listPageSize } from "../../../server/lists";

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const { search, page, many } = listAddress(await searchParams);
  const list = await listApplications(member, { search, page, jobIds: many("job"), stages: knownStages(many("stage")) });
  return <>
    <PageHeading title="Applications" description="Everyone who applied, newest first." />
    <ApplicationsList {...list} pageSize={listPageSize} />
  </>;
}

export const metadata = { title: "Applications" };
