import { applicationStages, type ApplicationStage } from "./policy.ts";

export type JobState = "draft" | "published" | "closed";
const states = ["draft", "published", "closed"] as const;

type Search = Record<string, string | string[] | undefined>;
/** The words, choices and page an address asks for. Anything unknown is left out, so an old link still opens. */
export function listAddress(params: Search) {
  const one = (key: string) => { const value = params[key]; return (Array.isArray(value) ? value[0] : value)?.trim() ?? ""; };
  const page = Number(one("page"));
  return { search: one("search").slice(0, 120), page: Number.isInteger(page) && page > 0 && page < 100_000 ? page : 1, many: (key: string) => one(key).split(",").filter(Boolean) };
}
export const knownStates = (values: string[]) => states.filter((state) => values.includes(state));
export const knownStages = (values: string[]): ApplicationStage[] => applicationStages.filter((stage) => values.includes(stage));
