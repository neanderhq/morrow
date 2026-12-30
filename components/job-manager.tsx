"use client";

import { usePageLoads } from "@/components/page-loads";
import { BriefcaseBusiness, LoaderCircle, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { PageHeading } from "@/components/app-shell";
import { useAsk } from "@/components/ask";
import { InitialsAvatar } from "@/components/initials-avatar";
import { EmptyList } from "@/components/empty-list";
import { ListSearch, Pager, RowMenu, useListAddress } from "@/components/list-parts";
import { MultiSelect } from "@/components/multi-select";
import { RecordDrawer } from "@/components/record-drawer";
import { SearchSelect } from "@/components/search-select";
import { clearToast, toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { send } from "@/lib/send";
import { useUnsaved } from "@/lib/unsaved";

type Employment = "full_time" | "part_time" | "contract";
type Job = {
  id: string; title: string; department: string | null; location: string; employmentType: Employment; remote: boolean; description: string;
  hiringManagerId: string | null; hiringManagerName: string | null; interviewerIds: string[]; bookedInterviews: Record<string, number>;
  state: "draft" | "published" | "closed"; reopenState: string | null; updatedAt: Date; applicationCount: number;
};
type Person = { id: string; name: string; email: string };
type Draft = Pick<Job, "title" | "location" | "employmentType" | "remote" | "description" | "interviewerIds"> & { department: string; hiringManagerId: string };

const employment: Record<Employment, string> = { full_time: "Full time", part_time: "Part time", contract: "Contract" };
const states = { draft: ["Draft", "neutral"], published: ["Published", "success"], closed: ["Closed", "warning"] } as const;
const blank: Draft = { title: "", department: "", location: "", employmentType: "full_time", remote: false, description: "", hiringManagerId: "", interviewerIds: [] };
const draftOf = (job: Job): Draft => ({ title: job.title, department: job.department ?? "", location: job.location, employmentType: job.employmentType, remote: job.remote, description: job.description, hiringManagerId: job.hiringManagerId ?? "", interviewerIds: job.interviewerIds });
const applications = (count: number) => `${count} ${count === 1 ? "application" : "applications"}`;
const pageSize = 25;

function JobDrawer({ job, open, people, close, created, ask }: { job: Job | null; open: boolean; people: { hiringManagers: Person[]; interviewers: Person[] }; close: () => void; created: () => void; ask: ReturnType<typeof useAsk>[0] }) {
  const router = useRouter();
  const [start] = useState(() => job ? draftOf(job) : blank);
  const [draft, setDraft] = useState(start), [saving, setSaving] = useState(false), [error, setError] = useState("");
  const alert = useRef<HTMLParagraphElement>(null);
  const dirty = open && JSON.stringify(draft) !== JSON.stringify(start);
  useUnsaved(dirty);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  const set = (change: Partial<Draft>) => setDraft((now) => ({ ...now, ...change }));
  const person = (one: Person) => ({ value: one.id, label: one.name, detail: one.email });

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const leaving = job ? people.interviewers.filter((one) => job.interviewerIds.includes(one.id) && !draft.interviewerIds.includes(one.id) && job.bookedInterviews[one.id]) : [];
    if (job && leaving.length && !await ask({ title: "Remove an interviewer with booked interviews?", action: "Save anyway",
      text: `${leaving.map((one) => `${one.name} has ${job.bookedInterviews[one.id]} booked`).join(", ")} for this job. The bookings stay in the plan, but ${leaving.length === 1 ? "this person" : "these people"} can no longer open the applications.` })) return;
    setSaving(true); setError("");
    try {
      await send(job ? `/api/jobs/${job.id}` : "/api/jobs", job ? "PATCH" : "POST", { ...draft, hiringManagerId: draft.hiringManagerId || null, ...(job ? { updatedAt: job.updatedAt } : {}) });
      toast(job ? "Job saved" : "Draft created. Publish it when it is ready.");
      close();
      if (!job) created();
      router.refresh();
    } catch (failure) { setError((failure as Error).message); } finally { setSaving(false); }
  }
  return <RecordDrawer open={open} close={close} title={job ? "Edit job" : "New job"} unsaved={dirty} saving={saving}
    footer={<Button type="submit" form="job-form" disabled={saving}>{saving && <LoaderCircle className="animate-spin" aria-hidden="true" />}{job ? "Save changes" : "Create draft"}</Button>}>
    <form id="job-form" className="grid min-w-0 gap-4" onSubmit={save}>
      {error && <p ref={alert} tabIndex={-1} role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive outline-none">{error}</p>}
      <div className="grid gap-2"><Label htmlFor="job-title">Job title</Label><Input id="job-title" required minLength={2} maxLength={140} value={draft.title} onChange={(event) => set({ title: event.target.value })} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2"><Label htmlFor="job-location">Location</Label><Input id="job-location" required maxLength={140} placeholder="City or country" value={draft.location} onChange={(event) => set({ location: event.target.value })} /></div>
        <div className="grid gap-2"><Label htmlFor="job-department">Department (optional)</Label><Input id="job-department" maxLength={100} value={draft.department} onChange={(event) => set({ department: event.target.value })} /></div>
      </div>
      <div className="grid gap-2"><Label htmlFor="job-employment">Employment type</Label>
        <Select value={draft.employmentType} onValueChange={(value) => set({ employmentType: value as Employment })}><SelectTrigger id="job-employment" className="w-full"><SelectValue /></SelectTrigger><SelectContent position="popper">{Object.entries(employment).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></div>
      <div className="flex min-h-9 items-center gap-3"><Checkbox id="job-remote" checked={draft.remote} onCheckedChange={(on) => set({ remote: on === true })} /><Label htmlFor="job-remote">People can work remotely</Label></div>
      <div className="grid gap-2"><Label htmlFor="job-manager">Hiring manager (optional)</Label>
        <SearchSelect id="job-manager" label="Hiring manager" empty="Nobody yet" many="people" clearable className="w-full" options={people.hiringManagers.map(person)} value={draft.hiringManagerId ? [draft.hiringManagerId] : []} onChange={([value = ""]) => set({ hiringManagerId: value })} /></div>
      <div className="grid gap-2"><Label htmlFor="job-interviewers">Interviewers (optional)</Label>
        {people.interviewers.length ? <SearchSelect id="job-interviewers" label="Interviewers" empty="Nobody yet" many="people" multiple className="w-full" options={people.interviewers.map(person)} value={draft.interviewerIds} onChange={(interviewerIds) => set({ interviewerIds })} />
          : <p className="text-sm text-muted-foreground">Nobody here is an interviewer yet. An admin invites people under Settings.</p>}</div>
      <div className="grid gap-2"><Label htmlFor="job-description">Description</Label><Textarea id="job-description" aria-describedby="job-description-help" required minLength={10} maxLength={20000} rows={12} value={draft.description} onChange={(event) => set({ description: event.target.value })} />
        <p id="job-description-help" className="text-sm text-muted-foreground">Start a line with # for a heading or with - for a list. An empty line starts a new paragraph.</p></div>
    </form>
  </RecordDrawer>;
}

export function JobManager({ jobs, people, canManage }: { jobs: Job[]; people: { hiringManagers: Person[]; interviewers: Person[] }; canManage: boolean }) {
  const router = useRouter(), address = useListAddress(), { open: openPage } = usePageLoads();
  const [editing, setEditing] = useState<{ key: number; job: Job | null; open: boolean }>({ key: 0, job: null, open: false });
  const [error, setError] = useState(""), [working, setWorking] = useState("");
  const [ask, question] = useAsk();
  const edit = (job: Job | null) => setEditing((now) => ({ key: now.key + 1, job, open: true }));
  const filtered = Boolean(address.get("search") || address.get("status"));
  // A filter must not hide the draft somebody just made.
  const showDraft = () => { if (address.get("search") || (address.get("status") && !address.many("status").includes("draft"))) address.change({ search: "", status: "draft" }); };
  const page = Math.min(Math.max(1, Number(address.get("page")) || 1), Math.max(1, Math.ceil(jobs.length / pageSize)));

  async function change(job: Job, action: "publish" | "close" | "reopen") {
    const publicAgain = job.reopenState !== "draft";
    const words = {
      publish: { title: `Publish ${job.title}?`, text: "It appears on your careers page and people can apply.", action: "Publish", done: "Job published" },
      close: { title: `Close ${job.title}?`, text: `${job.state === "published" ? "It leaves your careers page and nobody can apply. " : ""}${job.applicationCount ? `Its ${applications(job.applicationCount)} stay. New interviews and scorecards wait until you reopen it.` : "You can reopen it later."}`, action: "Close job", done: "Job closed" },
      reopen: { title: `Reopen ${job.title}?`, text: publicAgain ? "It appears on your careers page again and people can apply." : "It becomes a draft again. Nobody outside sees it.", action: "Reopen", done: publicAgain ? "Job reopened and public again" : "Job is a draft again" },
    }[action];
    if (!await ask({ title: words.title, text: words.text, action: words.action, destructive: action === "close" })) return;
    setWorking(job.id); setError(""); clearToast();
    try { await send(`/api/jobs/${job.id}/status`, "POST", { action }); toast(words.done); } catch (failure) { setError((failure as Error).message); } finally { setWorking(""); router.refresh(); }
  }
  async function copy(job: Job) {
    setError("");
    if (await copyTextToClipboard(new URL(`/careers/${job.id}`, location.origin).href)) toast("Link copied. Share it with applicants.");
    else setError("Copying was blocked. Open the public page and copy its address.");
  }

  return <>
    <PageHeading title="Jobs" description={canManage ? "Every opening, who is responsible and how many people applied." : "The openings you are assigned to."} />
    <div className="grid min-w-0 gap-4" aria-busy={address.pending}>
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
      <div data-list-tools="">
        <MultiSelect label="Status" all="All statuses" many="statuses" className="md:w-40" options={Object.entries(states).map(([value, [label]]) => ({ value, label }))} value={address.many("status")} onChange={(next) => address.change({ status: next.join(",") })} />
        <ListSearch label="Search jobs" placeholder="Search jobs" value={address.get("search")} onChange={(search) => address.change({ search })} />
        {canManage && <Button type="button" onClick={() => edit(null)}><Plus />New job</Button>}
      </div>
      <div data-table-frame="" role="region" aria-label="Jobs" tabIndex={0} className="overflow-x-auto">
        {jobs.length > 0 && <Table>
          <TableHeader><TableRow><TableHead data-list-count="" className="whitespace-nowrap">{jobs.length} {jobs.length === 1 ? "job" : "jobs"}</TableHead><TableHead>Hiring manager</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Applications</TableHead><TableHead className="w-10 text-right"><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>{jobs.slice((page - 1) * pageSize, page * pageSize).map((job) => <TableRow key={job.id} id={`job-${job.id}`} aria-busy={working === job.id}>
            <TableCell className="min-w-56 [overflow-wrap:anywhere]"><Link href={`/applications?job=${job.id}`} className="font-medium hover:underline">{job.title}</Link><div className="text-muted-foreground">{[job.department, job.location, employment[job.employmentType], job.remote && !/remote/i.test(job.location) && "Remote"].filter(Boolean).join(" · ")}</div></TableCell>
            <TableCell>{job.hiringManagerName ? <span className="flex min-w-32 items-center gap-2"><InitialsAvatar id={job.hiringManagerId} name={job.hiringManagerName} size="small" />{job.hiringManagerName}</span> : <span className="text-muted-foreground">Nobody yet</span>}</TableCell>
            <TableCell><Badge variant="secondary" data-status-badge={states[job.state][1]}>{states[job.state][0]}</Badge></TableCell>
            <TableCell className="text-right tabular-nums">{job.applicationCount}</TableCell>
            <TableCell data-compact-actions="" className="text-right"><RowMenu name={job.title} actions={[
              { label: "View applications", run: () => openPage(`/applications?job=${job.id}`) },
              canManage && { label: "Edit", run: () => edit(job) },
              job.state === "published" && { label: "Open public page", run: () => { window.open(`/careers/${job.id}`, "_blank", "noopener"); } },
              job.state === "published" && { label: "Copy public link", run: () => void copy(job) },
              canManage && job.state === "draft" && { label: "Publish", run: () => void change(job, "publish") },
              canManage && job.state === "closed" && { label: "Reopen", run: () => void change(job, "reopen") },
              canManage && job.state !== "closed" && { label: "Close", destructive: true, run: () => void change(job, "close") },
            ]} /></TableCell>
          </TableRow>)}</TableBody>
        </Table>}
        {!jobs.length && (filtered ? <EmptyList icon={BriefcaseBusiness} title="No matching jobs" text="Try another search or clear your filters." clear={address.clear} />
          : <EmptyList icon={BriefcaseBusiness} title="No jobs yet" text={canManage ? "Create a draft, check it and publish it. Then people can apply." : "You see a job here as soon as someone assigns it to you."} />)}
      </div>
      <Pager page={page} pageSize={pageSize} total={jobs.length} noun="jobs" onPage={(next) => address.change({ page: String(next) })} />
    </div>
    {canManage && <JobDrawer key={editing.key} job={editing.job} open={editing.open} people={people} ask={ask} created={showDraft} close={() => setEditing((now) => ({ ...now, open: false }))} />}
    {question}
  </>;
}
