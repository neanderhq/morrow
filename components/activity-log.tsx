"use client";

import { ScrollText } from "lucide-react";
import Link from "next/link";
import { DateField } from "@/components/date-field";
import { EmptyList } from "@/components/empty-list";
import { Pager, useListAddress } from "@/components/list-parts";
import { LocalTime } from "@/components/local-time";
import { SearchSelect } from "@/components/search-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { auditActions, type AuditAction } from "../server/audit";
import { roleLabels, type ApplicationStage, type StaffRole } from "../server/policy";
import { stageLabels } from "../server/stages";

type Entry = { id: string; action: string; details: unknown; createdAt: Date; actorLabel: string; recordLabel: string; recordHref: string | null };
type User = { id: string; name: string; email: string };

const labels: Record<AuditAction, string> = {
  "staff.invited": "Person invited",
  "staff.invitation_accepted": "Invitation accepted",
  "staff.role_changed": "Role changed",
  "staff.deactivated": "Person deactivated",
  "staff.reactivated": "Person activated again",
  "staff.reset_link_created": "Password link created",
  "staff.password_reset_requested": "New password requested",
  "staff.invitation_renewed": "Invitation sent again",
  "staff.invitation_cancelled": "Invitation cancelled",
  "staff.password_changed": "Password changed",
  "workspace.renamed": "Company name changed",
  "workspace.logo_changed": "Company logo changed",
  "workspace.logo_removed": "Company logo removed",
  "job.created": "Job created",
  "job.edited": "Job edited",
  "job.published": "Job published",
  "job.closed": "Job closed",
  "job.reopened": "Job reopened",
  "application.received": "Application received",
  "application.repeated": "Same application sent again",
  "application.stage_changed": "Stage changed",
  "application.note_added": "Note added",
  "application.note_deleted": "Note deleted",
  "interview.scheduled": "Interview booked",
  "interview.rescheduled": "Interview moved",
  "interview.cancelled": "Interview cancelled",
  "application.rejection_email_prepared": "Rejection email written",
  "application.rejection_email_accepted": "Rejection email sent",
  "application.rejection_email_failed": "Rejection email not sent",
  "application.rejection_email_unknown": "Rejection email may not have arrived",
  "application.rejection_email_cancelled": "Rejection email dropped",
};

/** From what to what, in the words of the screens. */
function change(entry: Entry) {
  const details = (entry.details ?? {}) as Record<string, unknown>;
  const word = (value: unknown) => typeof value !== "string" ? "" : stageLabels[value as ApplicationStage] ?? roleLabels[value as StaffRole] ?? value.charAt(0).toUpperCase() + value.slice(1);
  if (details.byHand === true) return "Confirmed by hand";
  const from = word(details.from ?? details.previousRole), to = word(details.to ?? details.role);
  return from && to ? `${from} → ${to}` : entry.action.startsWith("staff.") ? to : "";
}

export function ActivityLog({ events, users, total, page, pageSize, problem }: { events: Entry[]; users: User[]; total: number; page: number; pageSize: number; problem: string }) {
  const address = useListAddress();
  const filtered = ["action", "userId", "from", "to"].some((key) => address.get(key));
  const one = (key: string) => address.get(key) ? [address.get(key)] : [];
  return <div className="grid min-w-0 gap-4" aria-busy={address.pending}>
    {problem && <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{problem}</p>}
    <div data-list-tools="">
      <SearchSelect label="What happened" empty="Everything" many="kinds" clearable className="md:w-44" options={auditActions.map((value) => ({ value, label: labels[value] }))} value={one("action")} onChange={([action = ""]) => address.change({ action })} />
      <SearchSelect label="Person" empty="Everyone" many="people" clearable className="md:w-40" options={users.map((user) => ({ value: user.id, label: user.name, detail: user.email }))} value={one("userId")} onChange={([userId = ""]) => address.change({ userId })} />
      <DateField label="From" empty="From" clearable className="md:w-36" value={address.get("from")} onChange={(from) => address.change({ from, ...(from && address.get("to") && from > address.get("to") ? { to: "" } : {}) })} />
      <DateField label="Until" empty="Until" clearable className="md:w-36" min={address.get("from") || undefined} value={address.get("to")} onChange={(to) => address.change({ to })} />
    </div>
    <div data-table-frame="" role="region" aria-label="Activity" tabIndex={0} className="overflow-x-auto">
      {events.length > 0 ? <Table>
        <TableHeader><TableRow><TableHead data-list-count="" className="whitespace-nowrap">{total} {total === 1 ? "entry" : "entries"}</TableHead><TableHead>About</TableHead><TableHead>By</TableHead><TableHead>When</TableHead></TableRow></TableHeader>
        <TableBody>{events.map((entry) => <TableRow key={entry.id}>
          <TableCell className="min-w-32 [overflow-wrap:anywhere]"><span className="font-medium">{labels[entry.action as AuditAction] ?? "Change"}</span>{change(entry) && <div className="text-muted-foreground">{change(entry)}</div>}</TableCell>
          <TableCell className="min-w-32 [overflow-wrap:anywhere]">{entry.recordHref ? <Link href={entry.recordHref} className="hover:underline">{entry.recordLabel}</Link> : entry.recordLabel}</TableCell>
          <TableCell className="min-w-28 [overflow-wrap:anywhere]">{entry.actorLabel}</TableCell>
          <TableCell className="min-w-28 whitespace-normal"><LocalTime value={entry.createdAt} /></TableCell>
        </TableRow>)}</TableBody>
      </Table> : filtered ? <EmptyList icon={ScrollText} title="Nothing matches" text="Choose other filters or clear them." clear={address.clear} /> : <EmptyList icon={ScrollText} title="Nothing yet" text="Changes to people, jobs and applications appear here." />}
    </div>
    <Pager page={page} pageSize={pageSize} total={total} noun="activity" onPage={(next) => address.change({ page: String(next) })} />
  </div>;
}
