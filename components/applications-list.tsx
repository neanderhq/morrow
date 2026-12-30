"use client";

import { usePageLoads } from "@/components/page-loads";
import { ClipboardList } from "lucide-react";
import Link from "next/link";
import { EmptyList } from "@/components/empty-list";
import { ListSearch, Pager, PersonCell, RowMenu, useListAddress } from "@/components/list-parts";
import { LocalTime } from "@/components/local-time";
import { MultiSelect } from "@/components/multi-select";
import { SearchSelect } from "@/components/search-select";
import { StageBadge } from "@/components/stage-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { applicationStages } from "../server/policy";
import { stageLabels } from "../server/stages";

type Application = { id: string; candidateId: string; stage: string; createdAt: Date; jobTitle: string; applicantName: string; applicantEmail: string | null };

export function ApplicationsList({ applications, jobs, total, page, pageSize }: { applications: Application[]; jobs: { id: string; title: string }[]; total: number; page: number; pageSize: number }) {
  const address = useListAddress(), { open } = usePageLoads();
  const filtered = Boolean(address.get("search") || address.get("job") || address.get("stage"));
  return <div className="grid min-w-0 gap-4" aria-busy={address.pending}>
    <div data-list-tools="">
      <SearchSelect label="Job" empty="All jobs" many="jobs" multiple className="md:w-52" options={jobs.map((job) => ({ value: job.id, label: job.title }))} value={address.many("job")} onChange={(next) => address.change({ job: next.join(",") })} />
      <MultiSelect label="Stage" all="All stages" many="stages" className="md:w-40" options={applicationStages.map((value) => ({ value, label: stageLabels[value] }))} value={address.many("stage")} onChange={(next) => address.change({ stage: next.join(",") })} />
      <ListSearch label="Search applications" placeholder="Search applications" value={address.get("search")} onChange={(search) => address.change({ search })} />
    </div>
    <div data-table-frame="" role="region" aria-label="Applications" tabIndex={0} className="overflow-x-auto">
      {applications.length > 0 ? <Table>
        <TableHeader><TableRow><TableHead data-list-count="" className="whitespace-nowrap">{total} {total === 1 ? "application" : "applications"}</TableHead><TableHead>Job</TableHead><TableHead>Stage</TableHead><TableHead>Received</TableHead><TableHead className="w-10 text-right"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{applications.map((item) => <TableRow key={item.id}>
          <TableCell><PersonCell id={item.candidateId} label={item.applicantName} name={<Link href={`/applications/${item.id}`} className="hover:underline">{item.applicantName}</Link>} detail={item.applicantEmail} /></TableCell>
          <TableCell className="min-w-40 [overflow-wrap:anywhere]">{item.jobTitle}</TableCell>
          <TableCell><StageBadge stage={item.stage} /></TableCell>
          <TableCell className="whitespace-nowrap"><LocalTime value={item.createdAt} day /></TableCell>
          <TableCell data-compact-actions="" className="text-right"><RowMenu name={item.applicantName} actions={[
            { label: "Open application", run: () => open(`/applications/${item.id}`) },
            { label: "All applications of this person", run: () => open(`/candidates/${item.candidateId}`) },
            { label: "Download résumé", run: () => location.assign(`/api/applications/${item.id}/resume`) },
          ]} /></TableCell>
        </TableRow>)}</TableBody>
      </Table> : filtered ? <EmptyList icon={ClipboardList} title="No matching applications" text="Try another search or clear your filters." clear={address.clear} />
        : <EmptyList icon={ClipboardList} title="No applications yet" text="They appear here as soon as someone applies for a published job you can see." />}
    </div>
    <Pager page={page} pageSize={pageSize} total={total} noun="applications" onPage={(next) => address.change({ page: String(next) })} />
  </div>;
}
