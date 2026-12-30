"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useAsk } from "@/components/ask";
import { clearToast, toast } from "@/components/toast";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { send, SendError } from "@/lib/send";
import { stageQuestion } from "../server/confirmations";
import { applicationStages, type ApplicationStage } from "../server/policy";
import { stageLabels } from "../server/stages";

export function ApplicationStageSelect({ id, name, stage, canChange }: { id: string; name: string; stage: ApplicationStage; canChange: boolean }) {
  const router = useRouter();
  const [error, setError] = useState(""), [chosen, setChosen] = useState<ApplicationStage | null>(null);
  const [refreshing, refresh] = useTransition();
  const [ask, question] = useAsk();
  // A problem is about the stage shown next to it. Once that changes, the message is old.
  const [about, setAbout] = useState<ApplicationStage | null>(null);
  if (error && !refreshing && chosen === null) {
    if (about === null) setAbout(stage);
    else if (about !== stage) { setError(""); setAbout(null); }
  }
  async function change(next: ApplicationStage) {
    if (next === stage) return;
    const to = stageLabels[next];
    const words = stageQuestion(name, stage, next);
    if (words && !await ask(words)) return;
    setChosen(next); setError(""); setAbout(null); clearToast();
    try {
      await send(`/api/applications/${id}/stage`, "PATCH", { stage: next, from: stage });
      toast(`${name} is now in ${to}`);
      dispatchEvent(new CustomEvent("morrow:application-stage-changed", { detail: id }));
    } catch (failure) { setError(failure instanceof SendError ? failure.message : "The stage could not be changed. Try again."); }
    // Until the page has the new stage, the menu shows the choice and waits. Otherwise a quick second change starts from the old one.
    refresh(() => { router.refresh(); setChosen(null); });
  }
  return <div className="grid gap-2">
    <Label htmlFor="application-stage">Stage</Label>
    <Select value={chosen ?? stage} disabled={!canChange || chosen !== null || refreshing} onValueChange={(next) => void change(next as ApplicationStage)}>
      <SelectTrigger id="application-stage" className="w-full"><SelectValue /></SelectTrigger>
      <SelectContent position="popper">{applicationStages.map((value) => <SelectItem key={value} value={value}>{stageLabels[value]}</SelectItem>)}</SelectContent>
    </Select>
    {!canChange && <p className="text-muted-foreground">Recruiters and the hiring manager change the stage.</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {question}
  </div>;
}
