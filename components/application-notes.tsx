"use client";

import { RecordLoad } from "@/components/page-loads";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAsk } from "@/components/ask";
import { InitialsAvatar } from "@/components/initials-avatar";
import { LocalTime } from "@/components/local-time";
import { toast } from "@/components/toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { send } from "@/lib/send";
import { useUnsaved } from "@/lib/unsaved";
import { noteDeletionQuestion } from "@/server/confirmations";

type Note = { id: string; body: string; createdAt: string; authorUserId: string; authorName: string };

export function ApplicationNotes({ id, currentUserId, isAdmin }: { id: string; currentUserId: string; isAdmin: boolean }) {
  const [notes, setNotes] = useState<Note[] | null>(null), [text, setText] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [attempt, setAttempt] = useState(0);
  const [ask, question] = useAsk();
  useUnsaved(text.trim() !== "");
  useEffect(() => {
    let active = true;
    send<{ notes: Note[] }>(`/api/applications/${id}/notes`, "GET").then((data) => { if (active) setNotes(data.notes); }, (failure) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [id, attempt]);
  async function add(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const { note } = await send<{ note: Note }>(`/api/applications/${id}/notes`, "POST", { body: text });
      setNotes((now) => [note, ...(now ?? [])]);
      setText("");
    } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  async function remove(note: Note) {
    if (!await ask(noteDeletionQuestion)) return;
    setError("");
    try {
      await send(`/api/applications/${id}/notes/${note.id}`, "DELETE");
      setNotes((now) => now?.filter((one) => one.id !== note.id) ?? null);
      toast("Note deleted");
    } catch (failure) { setError((failure as Error).message); }
  }
  return <div className="grid min-w-0 gap-4">
    <form onSubmit={add} className="grid gap-2">
      <Label htmlFor="application-note">New note</Label>
      <Textarea id="application-note" rows={3} maxLength={5000} required value={text} onChange={(event) => setText(event.target.value)} aria-describedby="application-note-help" />
      <div className="flex flex-wrap items-center justify-between gap-3"><p id="application-note-help" className="text-sm text-muted-foreground">Everyone who can open this application reads it.</p><Button type="submit" disabled={busy || !text.trim()}>{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}Add note</Button></div>
    </form>
    {notes && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {notes?.length === 0 && <p className="text-sm text-muted-foreground">No notes yet.</p>}
    {!notes && <RecordLoad label="Loading notes…" error={error} again={() => { setError(""); setAttempt((now) => now + 1); }} />}
    {!!notes?.length && <ol data-panel="" className="divide-y text-sm">{notes.map((note) => <li key={note.id} className="grid gap-2 px-4 py-3">
      <div className="flex items-center gap-2"><InitialsAvatar id={note.authorUserId} name={note.authorName} size="small" /><span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><strong className="font-medium">{note.authorName}</strong> <span className="text-muted-foreground"><LocalTime value={note.createdAt} /></span></span>
        {(isAdmin || note.authorUserId === currentUserId) && <Button type="button" variant="ghost" size="sm" aria-label={`Delete the note by ${note.authorName}`} onClick={() => void remove(note)}>Delete</Button>}</div>
      <p className="whitespace-pre-wrap leading-6 [overflow-wrap:anywhere]">{note.body}</p>
    </li>)}</ol>}
    {question}
  </div>;
}
