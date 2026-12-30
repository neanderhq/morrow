import type { ApplicationStage } from "./policy";

export const stageLabels: Record<ApplicationStage, string> = { applied: "Applied", screening: "Screening", interview: "Interview", offer: "Offer", hired: "Hired", rejected: "Rejected" };
export const stageTones: Record<ApplicationStage, string> = { applied: "neutral", screening: "info", interview: "info", offer: "warning", hired: "success", rejected: "critical" };
