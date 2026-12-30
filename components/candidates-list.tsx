"use client";

import { Users } from "lucide-react";
import Link from "next/link";
import { PageHeading } from "@/components/app-shell";
import { EmptyList } from "@/components/empty-list";
import { ListSearch, Pager, PersonCell, useListAddress } from "@/components/list-parts";
import { LocalTime } from "@/components/local-time";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Candidate = { id: string; name: string; email: string | null; applicationCount: number; latestApplicationAt: Date | null };

export function CandidatesList({ candidates, total, page, pageSize }: { candidates: Candidate[]; total: number; page: number; pageSize: number }) {
  const address = useListAddress();
  return <>
    <PageHeading title="Candidates" description="Each person once, with all their applications.">
      <ListSearch label="Search candidates" placeholder="Search candidates" value={address.get("search")} onChange={(search) => address.change({ search })} />
    </PageHeading>
    <div className="grid min-w-0 gap-4" aria-busy={address.pending}>
    <div data-table-frame="" role="region" aria-label="Candidates" tabIndex={0} className="overflow-x-auto">
      {candidates.length > 0 ? <Table>
        <TableHeader><TableRow><TableHead data-list-count="" className="whitespace-nowrap">{total} {total === 1 ? "candidate" : "candidates"}</TableHead><TableHead className="text-right">Applications</TableHead><TableHead>Latest</TableHead></TableRow></TableHeader>
        <TableBody>{candidates.map((person) => <TableRow key={person.id}>
          <TableCell><PersonCell id={person.id} label={person.name} name={<Link href={`/candidates/${person.id}`} className="hover:underline">{person.name}</Link>} detail={person.email} /></TableCell>
          <TableCell className="text-right tabular-nums">{person.applicationCount}</TableCell>
          <TableCell className="whitespace-nowrap">{person.latestApplicationAt && <LocalTime value={person.latestApplicationAt} day />}</TableCell>
        </TableRow>)}</TableBody>
      </Table> : address.get("search") ? <EmptyList icon={Users} title="No matching candidates" text="Try another name or email address." clear={address.clear} />
        : <EmptyList icon={Users} title="No candidates yet" text="Everyone who applies for a job you can see appears here." />}
    </div>
    <Pager page={page} pageSize={pageSize} total={total} noun="candidates" onPage={(next) => address.change({ page: String(next) })} />
    </div>
  </>;
}
