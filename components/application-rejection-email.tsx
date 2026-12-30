"use client";

import { RecordLoad } from "@/components/page-loads";
import { LoaderCircle, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useAsk } from "@/components/ask";
import { LocalTime } from "@/components/local-time";
import { RecordDrawer } from "@/components/record-drawer";
import { toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useUnsaved } from "@/lib/unsaved";
import { useApplicationSection } from "./application-section";

type Message = { id: string; stageEventId: string; status: string; subject: string; body: string; recipient: string; createdAt: string; updatedAt: string; createdBy: string | null; dispatchedBy: string | null; reason: string | null };
type State = { configured: boolean; sender: string | null; recipient: string | null; jobTitle: string; stage: string; stageEventId: string | null; messages: Message[] };

const status: Record<string, [string, string]> = {
  queued: ["Not sent yet", "warning"], sending: ["Sending", "info"], accepted: ["Sent", "success"], failed: ["Not sent", "critical"], unknown: ["May not have arrived", "warning"], cancelled: ["Dropped", "neutral"],
};

function EmailDrawer({ data, open, busy, error, save, close }: { data: State; open: boolean; busy: boolean; error: string; save: (draft: object) => Promise<boolean>; close: () => void }) {
  const [start] = useState(() => ({ id: crypto.randomUUID(), stageEventId: data.stageEventId, subject: "Update on your application",
    body: `Thank you for applying for ${data.jobTitle}. We have decided to close this application. We appreciate the time you spent with us.` }));
  const [draft, setDraft] = useState(start);
  const dirty = open && JSON.stringify(draft) !== JSON.stringify(start);
  useUnsaved(dirty);
  async function submit(event: FormEvent) { event.preventDefault(); if (await save(draft)) close(); }
  return <RecordDrawer open={open} close={close} title="Write rejection email" unsaved={dirty} saving={busy}
    footer={<Button type="submit" form="rejection-form" disabled={busy}>{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}{data.stage === "rejected" ? "Save email" : "Reject and save email"}</Button>}>
    <form id="rejection-form" className="grid min-w-0 gap-4" onSubmit={submit}>
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
      <p className="text-sm text-muted-foreground">{data.stage === "rejected" ? "" : "Saving moves the application to Rejected. "}The email goes out only when you press Send afterwards.</p>
      <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm [overflow-wrap:anywhere]"><dt className="text-muted-foreground">To</dt><dd>{data.recipient}</dd><dt className="text-muted-foreground">From</dt><dd>{data.sender}</dd></dl>
      <div className="grid gap-2"><Label htmlFor="rejection-subject">Subject</Label><Input id="rejection-subject" required maxLength={180} value={draft.subject} onChange={(event) => setDraft({ ...draft, subject: event.target.value })} /></div>
      <div className="grid gap-2"><Label htmlFor="rejection-message">Message</Label><Textarea id="rejection-message" required rows={10} maxLength={5000} value={draft.body} onChange={(event) => setDraft({ ...draft, body: event.target.value })} /></div>
    </form>
  </RecordDrawer>;
}

export function ApplicationRejectionEmail({ id, name }: { id: string; name: string }) {
  const { data, error, busy, request } = useApplicationSection<State>(`/api/applications/${id}/rejection-email`);
  const router = useRouter();
  const [writing, setWriting] = useState({ key: 0, open: false });
  const [ask, question] = useAsk();
  useEffect(() => {
    const changed = (event: Event) => { if ((event as CustomEvent<string>).detail === id) void request(); };
    addEventListener("morrow:application-stage-changed", changed);
    return () => removeEventListener("morrow:application-stage-changed", changed);
  }, [id, request]);

  async function prepare(draft: object) {
    const saved = await request({ ...draft, action: "prepare" });
    if (saved) { toast("Email saved. Send it when you are ready."); router.refresh(); }
    return Boolean(saved);
  }
  async function deliver(message: Message, action: "send" | "retry") {
    const again = message.status === "unknown";
    if (!await ask({ title: again ? "Send this email again?" : `Send this email to ${name}?`, action: again ? "Send again" : "Send",
      text: again ? `The first one may have arrived. Then ${name} gets it twice.` : `It goes to ${message.recipient} now and cannot be taken back.` })) return;
    const next = await request({ id: message.id, action });
    if (next?.messages.find((one) => one.id === message.id)?.status === "accepted") toast("Email sent");
  }
  async function confirmed(message: Message) { if (await request({ id: message.id, action: "confirm" })) toast("Marked as sent"); }

  const has = data?.messages.some((message) => message.stageEventId === data.stageEventId);
  return <div className="grid min-w-0 gap-4" id="rejection-email">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-base font-semibold">Rejection email</h2>
      {data?.configured && data.recipient && !has && <Button type="button" onClick={() => setWriting((now) => ({ key: now.key + 1, open: true }))}><Mail />Write email</Button>}</div>
    {data && error && !writing.open && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!data && <RecordLoad label="Loading emails…" error={error} busy={busy} again={() => void request()} />}
    {data && !data.configured && <p className="text-sm text-muted-foreground">Email is off, so this app cannot send one. Write to {data.recipient ? <a href={`mailto:${data.recipient}`} className="underline underline-offset-4">{data.recipient}</a> : name} from your own mailbox. You can still move the application to Rejected.</p>}
    {data?.configured && !data.recipient && <p className="text-sm text-muted-foreground">This person left no email address.</p>}
    {data?.configured && data.recipient && !data.messages.length && <p className="text-sm text-muted-foreground">Nothing written yet. Changing the stage to Rejected sends nothing.</p>}
    {!!data?.messages.length && <ul data-panel="" className="divide-y text-sm">{data.messages.map((message) => {
      const [label, tone] = status[message.status] ?? [message.status, "neutral"], current = data.configured && data.stage === "rejected" && message.stageEventId === data.stageEventId;
      return <li key={message.id} className="grid min-w-0 gap-2 px-4 py-3 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2"><strong className="font-medium">{message.subject}</strong><Badge variant="secondary" data-status-badge={tone}>{label}</Badge></div>
        <p className="text-muted-foreground">To {message.recipient}. {message.dispatchedBy ? <>Sent by {message.dispatchedBy}, <LocalTime value={message.updatedAt} /></> : <>Written by {message.createdBy ?? "someone who left"}, <LocalTime value={message.createdAt} /></>}</p>
        <p className="whitespace-pre-wrap leading-6">{message.body}</p>
        {message.status === "failed" && <p>{message.reason || "The mail service did not take it."}</p>}
        {message.status === "unknown" && <p>The mail service did not answer, so nobody knows if it arrived. Ask {name}, or look for it in your mail service.</p>}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {message.status === "sending" && <Button type="button" variant="outline" disabled={busy} onClick={() => void request()}>Check again</Button>}
          {current && message.status === "queued" && <Button type="button" disabled={busy} onClick={() => void deliver(message, "send")}>Send email</Button>}
          {current && message.status === "failed" && <Button type="button" variant="outline" disabled={busy} onClick={() => void deliver(message, "retry")}>Try again</Button>}
          {message.status === "unknown" && <Button type="button" variant="outline" disabled={busy} onClick={() => void confirmed(message)}>It arrived</Button>}
          {current && message.status === "unknown" && <Button type="button" variant="outline" disabled={busy} onClick={() => void deliver(message, "retry")}>Send again</Button>}
        </div>
      </li>;
    })}</ul>}
    {data?.configured && data.recipient && <EmailDrawer key={writing.key} data={data} open={writing.open} busy={busy} error={error} save={prepare} close={() => setWriting((now) => ({ ...now, open: false }))} />}
    {question}
  </div>;
}
