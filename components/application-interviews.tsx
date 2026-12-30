"use client";

import { RecordLoad } from "@/components/page-loads";
import { CalendarPlus, LoaderCircle } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useAsk } from "@/components/ask";
import { DateField, today } from "@/components/date-field";
import { RowMenu } from "@/components/list-parts";
import { LocalTime } from "@/components/local-time";
import { RecordDrawer } from "@/components/record-drawer";
import { SearchSelect } from "@/components/search-select";
import { toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { displayInterviewTime, zonedLocalTime } from "@/lib/interview-time";
import { useUnsaved } from "@/lib/unsaved";
import { useApplicationSection } from "./application-section";

type Interview = { id: string; interviewerId: string; interviewerName: string; startsAt: string; endsAt: string | null; timeZone: string; location: string; status: string; revision: number };
type State = {
  canManage: boolean; closed: boolean; jobTitle: string; options: { id: string; name: string }[]; bookings: Interview[];
  history: { id: string; interviewId: string; event: string; actorName: string | null; at: string }[];
};
type Draft = { id: string; revision?: number; interviewerId: string; day: string; time: string; minutes: number; timeZone: string; location: string };

const two = (value: number) => String(value).padStart(2, "0");
const clock = (time: string) => new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: "UTC" }).format(new Date(`2026-01-01T${time}:00Z`));
const length = (minutes: number) => minutes < 60 ? `${minutes} minutes` : minutes % 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`;
const quarterHours = Array.from({ length: 96 }, (_, index) => `${two(Math.floor(index / 4))}:${two(index % 4 * 15)}`);
const lengths = [15, 30, 45, 60, 75, 90, 120, 180, 240];
// Browsers list some cities under an older name only. People can search for either.
const renamed: Record<string, string> = { "Asia/Calcutta": "Kolkata", "Asia/Katmandu": "Kathmandu", "Asia/Rangoon": "Yangon", "Asia/Saigon": "Ho Chi Minh City", "Europe/Kiev": "Kyiv" };
const zoneName = (zone: string) => zone.replaceAll("_", " ");
const done: Record<string, string> = { "interview.scheduled": "Booked", "interview.rescheduled": "Moved", "interview.cancelled": "Cancelled" };

function draftOf(booking: Interview | null): Draft {
  if (!booking) return { id: crypto.randomUUID(), interviewerId: "", day: "", time: "10:00", minutes: 60, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, location: "" };
  const start = zonedLocalTime(new Date(booking.startsAt), booking.timeZone);
  return { id: booking.id, revision: booking.revision, interviewerId: booking.interviewerId, day: start.slice(0, 10), time: start.slice(11), timeZone: booking.timeZone, location: booking.location,
    minutes: booking.endsAt ? Math.round((Date.parse(booking.endsAt) - Date.parse(booking.startsAt)) / 60_000) : 60 };
}
function when(booking: Interview) {
  const start = displayInterviewTime(booking.startsAt, booking.timeZone);
  const end = booking.endsAt && new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: booking.timeZone }).format(new Date(booking.endsAt));
  return `${start}${end ? ` to ${end}` : ""} (${zoneName(booking.timeZone)})`;
}

function InterviewDrawer({ booking, open, people, busy, error, save, close }: {
  booking: Interview | null; open: boolean; people: State["options"]; busy: boolean; error: string; save: (draft: Draft) => Promise<boolean>; close: () => void;
}) {
  const [start] = useState(() => draftOf(booking)), [draft, setDraft] = useState(start), [missing, setMissing] = useState("");
  const dirty = open && JSON.stringify(draft) !== JSON.stringify(start);
  useUnsaved(dirty);
  const zones = useMemo(() => [...new Set(["UTC", draft.timeZone, ...Intl.supportedValuesOf("timeZone")])].map((value) => ({ value, label: zoneName(value), detail: renamed[value] })), [draft.timeZone]);
  const set = (change: Partial<Draft>) => { setMissing(""); setDraft((now) => ({ ...now, ...change })); };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.interviewerId) return setMissing("Choose who holds the interview.");
    if (!draft.day) return setMissing("Choose a day.");
    if (await save(draft)) close();
  }
  return <RecordDrawer open={open} close={close} title={booking ? "Move interview" : "Book interview"} unsaved={dirty} saving={busy}
    footer={<Button type="submit" form="interview-form" disabled={busy}>{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}{booking ? "Save new time" : "Book interview"}</Button>}>
    <form id="interview-form" className="grid min-w-0 gap-4" onSubmit={submit}>
      <p className="text-sm text-muted-foreground">Nobody is told automatically. Copy the details afterwards and send them yourself.</p>
      {(missing || error) && <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{missing || error}</p>}
      <div className="grid gap-2"><Label htmlFor="booking-interviewer">Interviewer</Label><SearchSelect id="booking-interviewer" label="Interviewer" empty="Choose a person" many="people" className="w-full" options={people.map((person) => ({ value: person.id, label: person.name }))} value={draft.interviewerId ? [draft.interviewerId] : []} onChange={([interviewerId = ""]) => set({ interviewerId })} /></div>
      <div className="grid gap-2"><Label htmlFor="booking-day">Day</Label><DateField id="booking-day" label="Day" empty="Choose a day" min={today()} className="w-full" value={draft.day} onChange={(day) => set({ day })} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2"><Label htmlFor="booking-start">Start</Label><SearchSelect id="booking-start" label="Start" empty="Choose a time" many="times" className="w-full" options={[...new Set([...quarterHours, draft.time])].sort().map((value) => ({ value, label: clock(value), detail: value }))} value={[draft.time]} onChange={([time]) => set({ time })} /></div>
        <div className="grid gap-2"><Label htmlFor="booking-length">Length</Label><SearchSelect id="booking-length" label="Length" empty="Choose a length" many="lengths" className="w-full" options={[...new Set([...lengths, draft.minutes])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: length(value) }))} value={[String(draft.minutes)]} onChange={([minutes]) => set({ minutes: Number(minutes) })} /></div>
      </div>
      <div className="grid gap-2"><Label htmlFor="booking-zone">Time zone</Label><SearchSelect id="booking-zone" label="Time zone" empty="Choose a time zone" many="zones" className="w-full" options={zones} value={[draft.timeZone]} onChange={([timeZone]) => set({ timeZone })} /></div>
      <div className="grid gap-2"><Label htmlFor="booking-location">Place or meeting link</Label><Input id="booking-location" required maxLength={300} value={draft.location} onChange={(event) => set({ location: event.target.value })} /></div>
    </form>
  </RecordDrawer>;
}

export function ApplicationInterviews({ id, name }: { id: string; name: string }) {
  const { data, error, busy, request } = useApplicationSection<State>(`/api/applications/${id}/interviews`);
  const [editing, setEditing] = useState<{ key: number; booking: Interview | null; open: boolean }>({ key: 0, booking: null, open: false });
  const [copyProblem, setCopyProblem] = useState("");
  const [ask, question] = useAsk();
  const edit = (booking: Interview | null) => setEditing((now) => ({ key: now.key + 1, booking, open: true }));

  async function save({ day, time, minutes, ...draft }: Draft) {
    const start = `${day}T${time}`;
    const end = new Date(Date.parse(`${start}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);
    const action = draft.revision === undefined ? "schedule" : "reschedule";
    const saved = await request({ ...draft, start, end, action });
    if (saved) toast(action === "schedule" ? "Interview booked. Send the details to both people." : "Interview moved. Tell both people the new time.");
    return Boolean(saved);
  }
  async function cancel(booking: Interview) {
    if (!await ask({ title: "Cancel this interview?", text: `${booking.interviewerName} and ${name} are not told automatically. The interview stays in the list as cancelled.`, action: "Cancel interview", destructive: true })) return;
    if (await request({ id: booking.id, revision: booking.revision, action: "cancel" })) toast("Interview cancelled");
  }
  async function copy(booking: Interview) {
    const details = [`Interview for ${data!.jobTitle}`, when(booking), booking.location].join("\n");
    if (await copyTextToClipboard(details)) { setCopyProblem(""); toast("Details copied"); } else setCopyProblem(details);
  }
  return <div className="grid min-w-0 gap-4" id="manual-interviews">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-base font-semibold">Interviews</h2>
      {data?.canManage && <Button type="button" disabled={data.closed || !data.options.length} onClick={() => edit(null)}><CalendarPlus />Book interview</Button>}
    </div>
    {data?.canManage && data.closed && <p className="text-sm text-muted-foreground">This job is closed. Reopen it to book or move interviews.</p>}
    {data?.canManage && !data.closed && !data.options.length && <p className="text-sm text-muted-foreground">This job has no interviewers yet. Choose them under Jobs, Edit.</p>}
    {data && error && !editing.open && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {copyProblem && <div className="grid gap-2"><p role="alert" className="text-sm text-destructive">Copying was blocked. Select this text and copy it.</p><pre className="whitespace-pre-wrap rounded-lg bg-muted p-4 font-sans text-sm [overflow-wrap:anywhere]">{copyProblem}</pre></div>}
    {!data && <RecordLoad label="Loading interviews…" error={error} busy={busy} again={() => void request()} />}
    {data && !data.bookings.length && <p className="text-sm text-muted-foreground">No interviews yet.</p>}
    {!!data?.bookings.length && <ul data-panel="" className="divide-y text-sm">{data.bookings.map((booking) => {
      const cancelled = booking.status === "cancelled", past = Date.parse(booking.endsAt ?? booking.startsAt) < Date.now();
      return <li key={booking.id} className="flex items-start gap-3 px-4 py-3" aria-label={`Interview with ${booking.interviewerName}`}>
        <div className="grid min-w-0 flex-1 gap-1 [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center gap-2"><strong className="font-medium">{booking.interviewerName}</strong><Badge variant="secondary" data-status-badge={cancelled ? "critical" : past ? "neutral" : "info"}>{cancelled ? "Cancelled" : past ? "Past" : "Booked"}</Badge></div>
          <span>{when(booking)}</span><span className="text-muted-foreground">{booking.location}</span>
          {data.history.filter((entry) => entry.interviewId === booking.id).map((entry) => <span key={entry.id} className="text-muted-foreground">{done[entry.event]} by {entry.actorName ?? "someone who left"}, <LocalTime value={entry.at} /></span>)}
        </div>
        {!cancelled && <RowMenu name={`the interview with ${booking.interviewerName}`} actions={[
          { label: "Copy details", run: () => void copy(booking) },
          data.canManage && !data.closed && { label: "Move", run: () => edit(booking) },
          data.canManage && { label: "Cancel interview", destructive: true, run: () => void cancel(booking) },
        ]} />}
      </li>;
    })}</ul>}
    {data?.canManage && <InterviewDrawer key={editing.key} booking={editing.booking} open={editing.open} people={data.options} busy={busy} error={error} save={save} close={() => setEditing((now) => ({ ...now, open: false }))} />}
    {question}
  </div>;
}
