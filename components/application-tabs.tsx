"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { SlideMark } from "@/components/motion";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useOpenInView } from "@/lib/open-in-view";

/** The open tab lives in the address. Every tab stays on the page, so text typed in one is still there after looking at another. */
export function ApplicationTabs({ tabs }: { tabs: { key: string; label: string; content: ReactNode }[] }) {
  const asked = useSearchParams().get("tab"), path = usePathname();
  const open = tabs.some((tab) => tab.key === asked) ? asked! : tabs[0].key;
  const row = useRef<HTMLDivElement>(null);
  useOpenInView(row, "[data-state=active]", open);
  return <Tabs value={open} onValueChange={(next) => history.replaceState(null, "", next === tabs[0].key ? path : `${path}?tab=${next}`)} className="min-w-0 gap-4">
    <div ref={row} data-side-scroll=""><TabsList aria-label="Application" data-slide-track="" className="inline-flex h-auto w-fit items-center rounded-lg bg-muted p-0.5 group-data-[orientation=horizontal]/tabs:h-auto">
      <SlideMark className="rounded-md bg-[var(--segment-active)] shadow-sm" />
      {tabs.map((tab) => <TabsTrigger key={tab.key} value={tab.key} className="h-8 min-w-11 flex-none rounded-md px-2 text-sm font-medium text-muted-foreground max-md:h-11 data-[state=active]:border-transparent data-[state=active]:bg-[var(--segment-active)] data-[state=active]:text-foreground data-[state=active]:shadow-sm">{tab.label}</TabsTrigger>)}
    </TabsList></div>
    {tabs.map((tab) => <TabsContent key={tab.key} value={tab.key} forceMount className="min-w-0 data-[state=inactive]:hidden">{tab.content}</TabsContent>)}
  </Tabs>;
}
