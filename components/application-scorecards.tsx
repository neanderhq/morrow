"use client";

import { RecordLoad } from "@/components/page-loads";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAsk } from "@/components/ask";
import { LocalTime } from "@/components/local-time";
import { SearchSelect } from "@/components/search-select";
import { toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useUnsaved } from "@/lib/unsaved";
import { interviewRecommendations } from "@/server/interview-scorecard-validation";
import { useApplicationSection } from "./application-section";

type Rubric = { version: number; criteria: string[] };
type Card = { interviewerId: string; interviewerName: string; revision: number; submittedAt: string | null; ratings: (number | null)[] | null; notes: string | null; recommendation: string | null };
type State = {
  canManage: boolean; canReview: boolean; closed: boolean; rubric: Rubric | null; round: (Rubric & { id: string }) | null;
  interviewers: { id: string; name: string }[]; cards: Card[]; yourCard: Card | null;
};
type Request = ReturnType<typeof useApplicationSection<State>>["request"];
type Ask = ReturnType<typeof useAsk>[0];
const advice = (value: string | null) => interviewRecommendations.find((option) => option.value === value)?.label ?? "";
const tone: Record<string, string> = { advance: "success", debrief: "warning", decline: "critical" };

function Submitted({ card, criteria }: { card: Card; criteria: string[] }) {
  return <div className="grid min-w-0 gap-2 text-sm">
    <p className="flex flex-wrap items-center gap-2"><Badge variant="secondary" data-status-badge={tone[card.recommendation ?? ""] ?? "neutral"}>{advice(card.recommendation)}</Badge><span className="text-muted-foreground">Submitted <LocalTime value={card.submittedAt!} /></span></p>
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">{criteria.map((criterion, index) => <div key={criterion} className="contents"><dt className="[overflow-wrap:anywhere]">{criterion}</dt><dd className="tabular-nums">{card.ratings?.[index]} of 5</dd></div>)}</dl>
    <p className="whitespace-pre-wrap leading-6 [overflow-wrap:anywhere]">{card.notes}</p>
  </div>;
}

function YourScorecard({ card, round, busy, closed, request, ask }: { card: Card; round: Rubric; busy: boolean; closed: boolean; request: Request; ask: Ask }) {
  const start = { ratings: round.criteria.map((_, index) => card.ratings?.[index] ?? null), notes: card.notes ?? "", recommendation: card.recommendation ?? "" };
  const [draft, setDraft] = useState(start), [missing, setMissing] = useState("");
  useUnsaved(!card.submittedAt && JSON.stringify(draft) !== JSON.stringify(start));
  const set = (change: Partial<typeof draft>) => { setMissing(""); setDraft((now) => ({ ...now, ...change })); };
  if (card.submittedAt) return <Submitted card={card} criteria={round.criteria} />;
  async function save(action: "draft" | "submit") {
    if (action === "submit") {
      if (draft.ratings.includes(null) || !draft.notes.trim() || !draft.recommendation) return setMissing("Rate every point, write what you saw and choose a recommendation.");
      if (!await ask({ title: "Submit your scorecard?", text: "The hiring team reads it at once. You cannot change it afterwards.", action: "Submit" })) return;
    }
    if (await request({ action, ...draft, revision: card.revision })) toast(action === "submit" ? "Scorecard submitted" : "Draft saved. Only you see it.");
  }
  return <form className="grid min-w-0 gap-4" onSubmit={(event) => { event.preventDefault(); void save("submit"); }}>
    {round.criteria.map((criterion, index) => <div key={criterion} className="grid min-w-0 gap-2">
      <Label htmlFor={`scorecard-rating-${index}`} className="[overflow-wrap:anywhere]">{criterion}</Label>
      <Select value={draft.ratings[index] ? String(draft.ratings[index]) : ""} disabled={closed || busy} onValueChange={(value) => set({ ratings: draft.ratings.map((rating, at) => at === index ? Number(value) : rating) })}>
        <SelectTrigger id={`scorecard-rating-${index}`} className="w-full sm:w-64"><SelectValue placeholder="Choose 1 to 5" /></SelectTrigger>
        <SelectContent position="popper">{["1 · Far below", "2 · Below", "3 · As expected", "4 · Above", "5 · Far above"].map((label, at) => <SelectItem key={label} value={String(at + 1)}>{label}</SelectItem>)}</SelectContent>
      </Select>
    </div>)}
    <div className="grid gap-2"><Label htmlFor="scorecard-notes">What you saw and heard</Label><Textarea id="scorecard-notes" rows={5} maxLength={2000} value={draft.notes} disabled={closed || busy} onChange={(event) => set({ notes: event.target.value })} /></div>
    <div className="grid gap-2"><Label htmlFor="scorecard-recommendation">Recommendation</Label>
      <Select value={draft.recommendation} disabled={closed || busy} onValueChange={(recommendation) => set({ recommendation })}><SelectTrigger id="scorecard-recommendation" className="w-full sm:w-64"><SelectValue placeholder="Choose one" /></SelectTrigger><SelectContent position="popper">{interviewRecommendations.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>
    {missing && <p role="alert" className="text-sm text-destructive">{missing}</p>}
    <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={closed || busy} onClick={() => void save("draft")}>Save draft</Button><Button type="submit" disabled={closed || busy}>{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}Submit scorecard</Button></div>
  </form>;
}

export function ApplicationScorecards({ id }: { id: string }) {
  const { data, error, busy, request } = useApplicationSection<State>(`/api/applications/${id}/scorecards`);
  const [criteria, setCriteria] = useState(""), [selected, setSelected] = useState<string[]>([]);
  const [ask, question] = useAsk();
  const saved = data?.rubric?.criteria.join("\n") ?? "";
  useEffect(() => { setCriteria(saved); }, [saved]);
  useUnsaved(Boolean(data?.canManage) && criteria.trim() !== saved);
  const free = data?.interviewers.filter((person) => !data.cards.some((card) => card.interviewerId === person.id)) ?? [];
  async function saveCriteria(event: FormEvent) {
    event.preventDefault();
    const lines = criteria.split("\n").map((line) => line.trim()).filter(Boolean);
    if (await request({ action: "rubric", version: data?.rubric?.version ?? 0, criteria: lines })) toast("Points saved for this job");
  }
  async function assign(event: FormEvent) {
    event.preventDefault();
    if (selected.length && await request({ action: "assign", interviewerIds: selected })) { setSelected([]); toast("They can fill in their scorecards now"); }
  }
  return <div className="grid min-w-0 gap-6" id="interview-feedback">
    {data && error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!data && <RecordLoad label="Loading scorecards…" error={error} busy={busy} again={() => void request()} />}
    {data?.closed && <p className="text-sm text-muted-foreground">This job is closed. Reopen it to change scorecards.</p>}
    {data?.round && data.yourCard && <section className="grid gap-3"><h2 className="text-base font-semibold">Your scorecard</h2><YourScorecard key={data.round.id} card={data.yourCard} round={data.round} busy={busy} closed={data.closed} request={request} ask={ask} /></section>}
    {data?.canReview && data.round && <section className="grid gap-3"><div><h2 className="text-base font-semibold">What interviewers say</h2><p className="text-sm text-muted-foreground">{data.cards.filter((card) => card.submittedAt).length} of {data.cards.length} submitted</p></div>
      <ul data-panel="" className="divide-y">{data.cards.map((card) => <li key={card.interviewerId} className="grid min-w-0 gap-2 px-4 py-3"><strong className="text-sm font-medium [overflow-wrap:anywhere]">{card.interviewerName}</strong>{card.submittedAt ? <Submitted card={card} criteria={data.round!.criteria} /> : <p className="text-sm text-muted-foreground">Not submitted yet</p>}</li>)}</ul></section>}
    {data?.canManage && <form className="grid min-w-0 gap-2" onSubmit={assign}>
      <Label htmlFor="scorecard-people">Ask interviewers for a scorecard</Label>
      {!data.rubric ? <p className="text-sm text-muted-foreground">First write below what they should rate.</p> : !data.interviewers.length ? <p className="text-sm text-muted-foreground">This job has no interviewers yet. Choose them under Jobs, Edit.</p>
        : !free.length ? <p className="text-sm text-muted-foreground">Every interviewer of this job has one.</p>
        : <div className="flex flex-wrap gap-2"><SearchSelect id="scorecard-people" label="Interviewers" empty="Choose people" many="people" multiple className="w-full sm:w-64" options={free.map((person) => ({ value: person.id, label: person.name }))} value={selected} onChange={setSelected} /><Button type="submit" disabled={!selected.length || data.closed || busy}>Ask for scorecards</Button></div>}
    </form>}
    {data?.canManage && <form className="grid min-w-0 gap-2" onSubmit={saveCriteria}>
      <Label htmlFor="job-scorecard-criteria">What interviewers rate for this job</Label>
      <Textarea id="job-scorecard-criteria" rows={4} value={criteria} disabled={data.closed || busy} onChange={(event) => setCriteria(event.target.value)} aria-describedby="job-scorecard-help" />
      <div className="flex flex-wrap items-center justify-between gap-3"><p id="job-scorecard-help" className="text-sm text-muted-foreground">Two to eight points, one per line. Scorecards already asked for keep theirs.</p><Button type="submit" variant="outline" disabled={data.closed || busy || !criteria.trim() || criteria.trim() === saved}>Save points</Button></div>
    </form>}
    {data && !data.round && !data.canManage && <p className="text-sm text-muted-foreground">{data.canReview ? "Nobody was asked for a scorecard yet." : "You have no scorecard here yet. A recruiter asks you for one."}</p>}
    {question}
  </div>;
}
