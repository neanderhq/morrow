import { Badge } from "@/components/ui/badge";
import type { ApplicationStage } from "../server/policy";
import { stageLabels, stageTones } from "../server/stages";

export function StageBadge({ stage }: { stage: string }) {
  const known = stage as ApplicationStage;
  return <Badge variant="secondary" data-status-badge={stageTones[known] ?? "neutral"}>{stageLabels[known] ?? stage}</Badge>;
}
