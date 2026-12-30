import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { PageHeading } from "@/components/app-shell";
import { LocalTime } from "@/components/local-time";
import { PageName } from "@/components/page-name";
import { StageBadge } from "@/components/stage-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getMember } from "../../../../server/access";
import { getCandidateView } from "../../../../server/candidate-view";
import { isUuid } from "../../../../server/recruiting";

const load = cache(async (id: string) => {
  const member = await getMember();
  return member && isUuid(id) ? getCandidateView(member, id) : null;
});
type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).id))?.candidate.name ?? "Not found" };
}

export default async function CandidateDetailPage({ params }: Props) {
  if (!await getMember()) redirect("/login");
  const view = await load((await params).id);
  if (!view) notFound();
  const { candidate, applications } = view;
  return <>
    <PageName name={candidate.name} />
    <PageHeading title={candidate.name} description={candidate.email && <a href={`mailto:${candidate.email}`} className="hover:underline">{candidate.email}</a>} />
    <div data-table-frame="" role="region" aria-label="Applications" tabIndex={0} className="overflow-x-auto"><Table>
      <TableHeader><TableRow><TableHead data-list-count="" className="whitespace-nowrap">{applications.length} {applications.length === 1 ? "application" : "applications"}</TableHead><TableHead>Stage</TableHead><TableHead>Received</TableHead></TableRow></TableHeader>
      <TableBody>{applications.map((item) => <TableRow key={item.id}>
        <TableCell className="min-w-48 font-medium [overflow-wrap:anywhere]"><Link href={`/applications/${item.id}`} className="hover:underline">{item.jobTitle}</Link></TableCell>
        <TableCell><StageBadge stage={item.stage} /></TableCell>
        <TableCell className="whitespace-nowrap"><LocalTime value={item.createdAt} day /></TableCell>
      </TableRow>)}</TableBody>
    </Table></div>
  </>;
}
