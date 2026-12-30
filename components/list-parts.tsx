"use client";

import { ChevronLeft, ChevronRight, Ellipsis } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ComponentType, type ReactNode } from "react";
import { InitialsAvatar } from "@/components/initials-avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

/** Search, filters and page live in the address, so Back, a reload and a shared link show the same list. */
export function useListAddress() {
  const router = useRouter(), path = usePathname(), params = useSearchParams();
  const [pending, start] = useTransition();
  /** An empty value removes the entry. Any change but the page itself goes back to the first page. */
  function change(next: Record<string, string>) {
    const query = new URLSearchParams(params);
    if (!("page" in next)) query.delete("page");
    for (const [key, value] of Object.entries(next)) if (value) query.set(key, value); else query.delete(key);
    start(() => router.replace(query.size ? `${path}?${query}` : path, { scroll: "page" in next }));
  }
  const many = (key: string) => (params.get(key) ?? "").split(",").filter(Boolean);
  return { get: (key: string) => params.get(key) ?? "", many, change, pending, clear: () => start(() => router.replace(path, { scroll: false })) };
}

/** Searches while people type, a moment after the last key. */
export function ListSearch({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const sent = useRef(value), timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Follow the address when it changes from outside, such as Clear filters or Back.
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const submit = (next: string) => { clearTimeout(timer.current); if (next !== sent.current) { sent.current = next; onChange(next); } };
  return <form role="search" data-list-search="" onSubmit={(event) => { event.preventDefault(); submit(text.trim()); }}>
    <Input type="search" aria-label={label} placeholder={placeholder} value={text} maxLength={120} onChange={(event) => {
      const next = event.target.value;
      setText(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => submit(next.trim()), 300);
    }} />
  </form>;
}

export function Pager({ page, pageSize, total, noun, onPage }: { page: number; pageSize: number; total: number; noun: string; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages < 2) return null;
  return <nav aria-label={`Pages of ${noun}`} className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
    <span className="mr-2 tabular-nums">{(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total}</span>
    <Button type="button" variant="outline" size="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>
    <Button type="button" variant="outline" size="icon" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight /></Button>
  </nav>;
}

export function EmptyList({ icon: Icon, title, text, clear }: { icon: ComponentType<{ className?: string }>; title: string; text: string; clear?: () => void }) {
  return <div data-empty-state={clear ? "filtered" : "initial"} className="grid justify-items-center gap-2 px-4 py-10 text-center">
    <span aria-hidden="true" className="mb-2 grid size-10 place-items-center rounded-lg bg-muted text-muted-foreground"><Icon className="size-5" /></span>
    <h2 data-empty-title="" className="text-base font-semibold">{title}</h2>
    <p data-empty-description="" className="max-w-md text-sm text-muted-foreground">{text}</p>
    {clear && <Button type="button" variant="outline" className="mt-2" onClick={clear}>Clear filters</Button>}
  </div>;
}

export function PersonCell({ id, name, detail, badge }: { id: string; name: ReactNode; detail?: ReactNode; badge?: ReactNode }) {
  return <div className="flex min-w-48 items-center gap-3">
    <InitialsAvatar id={id} name={typeof name === "string" ? name : id} size="small" />
    <div className="min-w-0 [overflow-wrap:anywhere]"><div className="flex flex-wrap items-center gap-2 font-medium">{name}{badge}</div>{detail && <div className="text-muted-foreground">{detail}</div>}</div>
  </div>;
}

export type RowAction = { label: string; run: () => void; destructive?: boolean } | false | null | undefined;

export function RowMenu({ name, actions }: { name: string; actions: RowAction[] }) {
  const items = actions.filter((item) => !!item);
  if (!items.length) return null;
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={`More actions for ${name}`} className="relative max-md:before:absolute max-md:before:-inset-2"><Ellipsis /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">{items.map((item) => <DropdownMenuItem key={item.label} variant={item.destructive ? "destructive" : "default"} onSelect={item.run}>{item.label}</DropdownMenuItem>)}</DropdownMenuContent>
  </DropdownMenu>;
}
