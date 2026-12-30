"use client";

import { useRef, useState, type ReactNode } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

type Question = { title: string; text: string; action: string; destructive?: boolean };

/** Asks before a step that is hard to undo: `if (!await ask({...})) return`. Render `question` once. */
export function useAsk(): [(question: Question) => Promise<boolean>, ReactNode] {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState<Question>({ title: "", text: "", action: "" });
  const answer = useRef<(yes: boolean) => void>(() => undefined);
  const finish = (yes: boolean) => { setOpen(false); answer.current(yes); };
  const ask = (next: Question) => new Promise<boolean>((resolve) => { answer.current = resolve; setQuestion(next); setOpen(true); });
  return [ask, (
    <AlertDialog key="ask" open={open} onOpenChange={(next) => { if (!next) finish(false); }}>
      <AlertDialogContent data-motion="dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{question.title}</AlertDialogTitle>
          <AlertDialogDescription>{question.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={question.destructive ? "destructive" : "default"} onClick={() => finish(true)}>{question.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )];
}
