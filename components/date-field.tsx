"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (date: Date) => date.toISOString().slice(0, 10);
const add = (day: string, days: number) => { const date = utc(day); date.setUTCDate(date.getUTCDate() + days); return iso(date); };
const month = (day: string, by: number) => { const date = utc(`${day.slice(0, 7)}-01`); date.setUTCMonth(date.getUTCMonth() + by); return iso(date); };
const write = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" }).format(utc(day));
/** Today where the reader is. */
export const today = () => { const now = new Date(); return iso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))); };

/** One day, written YYYY-MM-DD. Weeks start on Monday. Arrow keys move by day and week, Page Up and Down by month. */
export function DateField({ id, label, empty, value, min, onChange, clearable, className = "" }: {
  id?: string; label: string; empty: string; value: string; min?: string; onChange: (day: string) => void; clearable?: boolean; className?: string;
}) {
  const [open, setOpen] = useState(false), [day, setDay] = useState("2026-01-01");
  const grid = useRef<HTMLDivElement>(null), move = useRef(false);
  useEffect(() => { if (open && move.current) { move.current = false; grid.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus(); } }, [open, day]);
  const go = (next: string, focus = true) => { move.current = focus; setDay(min && next < min ? min : next); };
  function show(next: boolean) { if (next) { const start = value || today(); setDay(min && start < min ? min : start); } setOpen(next); }
  function press(event: KeyboardEvent) {
    const last = () => add(month(day, 1), -1);
    const next = { ArrowLeft: () => add(day, -1), ArrowRight: () => add(day, 1), ArrowUp: () => add(day, -7), ArrowDown: () => add(day, 7), PageUp: () => month(day, -1), PageDown: () => month(day, 1), Home: () => month(day, 0), End: last }[event.key];
    if (next) { event.preventDefault(); go(next()); }
  }
  const first = month(day, 0), start = add(first, -((utc(first).getUTCDay() + 6) % 7));
  const shown = value ? write(value, { dateStyle: "medium" }) : empty;
  return <Popover open={open} onOpenChange={show} modal>
    <PopoverTrigger asChild>
      <button id={id} type="button" data-slot="select-trigger" data-multi-select="" className={className} aria-label={`${label}: ${shown}`}><span className={value ? "" : "text-muted-foreground"}>{shown}</span><CalendarDays aria-hidden="true" /></button>
    </PopoverTrigger>
    <PopoverContent align="start" collisionPadding={12} aria-label={label} data-date-field="" onOpenAutoFocus={(event) => { event.preventDefault(); grid.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus(); }}>
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="icon" aria-label="Previous month" disabled={!!min && first <= min} onClick={() => go(month(day, -1), false)}><ChevronLeft /></Button>
        <strong aria-live="polite" className="text-sm font-semibold">{write(day, { month: "long", year: "numeric" })}</strong>
        <Button type="button" variant="ghost" size="icon" aria-label="Next month" onClick={() => go(month(day, 1), false)}><ChevronRight /></Button>
      </div>
      <div ref={grid} data-days="" role="group" aria-label={write(day, { month: "long", year: "numeric" })} onKeyDown={press}>
        {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((name) => <span key={name} aria-hidden="true">{name}</span>)}
        {Array.from({ length: 42 }, (_, index) => add(start, index)).map((each) => <button key={each} type="button" data-day={each} data-outside={each.slice(0, 7) !== day.slice(0, 7) || undefined} aria-pressed={each === value} aria-current={each === today() ? "date" : undefined}
          aria-label={write(each, { dateStyle: "full" })} tabIndex={each === day ? 0 : -1} disabled={!!min && each < min} onClick={() => { onChange(each); setOpen(false); }}>{Number(each.slice(8))}</button>)}
      </div>
      {clearable && value && <Button type="button" variant="ghost" className="w-full" onClick={() => { onChange(""); setOpen(false); }}>Clear</Button>}
    </PopoverContent>
  </Popover>;
}
