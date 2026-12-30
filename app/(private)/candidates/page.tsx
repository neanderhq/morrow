import { redirect } from "next/navigation";
import { PageHeading } from "@/components/app-shell";
import { CandidatesList } from "../../../components/candidates-list";
import { getMember } from "../../../server/access";
import { listAddress } from "../../../server/list-address";
import { listCandidates, listPageSize } from "../../../server/lists";

export default async function CandidatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const member = await getMember();
  if (!member) redirect("/login");
  const { search, page } = listAddress(await searchParams);
  return <>
    <PageHeading title="Candidates" description="Each person once, with all their applications." />
    <CandidatesList {...await listCandidates(member, { search, page })} pageSize={listPageSize} />
  </>;
}

export const metadata = { title: "Candidates" };
