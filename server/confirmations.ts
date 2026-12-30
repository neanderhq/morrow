import type { ApplicationStage, StaffRole } from "./policy";
import { stageLabels } from "./stages.ts";

export type Question = { title: string; text: string; action: string; destructive?: boolean };

/** What to say before someone stops being a hiring manager. */
export function roleChangeWarning(from: StaffRole, to: StaffRole) {
  return from === "hiring_manager" && to !== "hiring_manager" ? "If this person is responsible for jobs, choose another hiring manager there first." : "";
}

/** The question before a stage change that matters to someone: hiring, rejecting, or taking either back. */
export function stageQuestion(name: string, from: ApplicationStage, to: ApplicationStage): Question | null {
  if (from === to) return null;
  if (to === "rejected") return { title: `Reject ${name}?`, text: "No email is sent. You can write one under Rejection email.", action: "Reject", destructive: true };
  if (to === "hired") return { title: `Mark ${name} as hired?`, text: "The job stays open until you close it.", action: "Mark as hired" };
  if (from === "hired" || from === "rejected") return { title: `Move ${name} back to ${stageLabels[to]}?`, text: `This person is marked as ${stageLabels[from].toLowerCase()} now.`, action: `Move to ${stageLabels[to]}` };
  return null;
}

export const noteDeletionQuestion: Question = { title: "Delete this note?", text: "It is gone for everyone and cannot come back.", action: "Delete note", destructive: true };
