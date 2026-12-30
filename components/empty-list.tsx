import type { ComponentType } from "react";
import { Button } from "@/components/ui/button";

export function EmptyList({ icon: Icon, title, text, clear }: { icon: ComponentType<{ className?: string }>; title: string; text: string; clear?: () => void }) {
  return <div data-empty-state={clear ? "filtered" : "initial"} className="grid justify-items-center gap-2 px-4 py-10 text-center">
    <span aria-hidden="true" className="mb-2 grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground"><Icon className="size-5" /></span>
    <h2 data-empty-title="" className="text-base font-semibold">{title}</h2>
    <p data-empty-description="" className="max-w-md text-sm text-muted-foreground">{text}</p>
    {clear && <Button type="button" variant="outline" className="mt-2" onClick={clear}>Clear filters</Button>}
  </div>;
}
