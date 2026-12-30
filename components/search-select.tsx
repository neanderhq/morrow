"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type SearchOption = { value: string; label: string; detail?: string };
type Props = {
  id?: string; label: string; options: readonly SearchOption[]; value: readonly string[]; onChange: (value: string[]) => void;
  /** What it says when nothing is chosen, and what several are called: "3 jobs". */
  empty: string; many: string; multiple?: boolean; clearable?: boolean; disabled?: boolean; className?: string; invalid?: boolean; describedBy?: string;
};

/** A long list to choose from: open it, type a few letters, press Enter. For one choice or, with `multiple`, several. */
export function SearchSelect({ id, label, options, value, onChange, empty, many, multiple, clearable, disabled, className = "", invalid, describedBy }: Props) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState(""), [active, setActive] = useState(0);
  const listId = useId(), list = useRef<HTMLDivElement>(null);
  const chosen = options.filter((option) => value.includes(option.value));
  const shown = !chosen.length ? empty : chosen.length === 1 ? chosen[0].label : `${chosen.length} ${many}`;
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const found = options.filter((option) => { const text = `${option.label} ${option.detail ?? ""}`.toLocaleLowerCase(); return words.every((word) => text.includes(word)); }).slice(0, 200);
  useEffect(() => { if (open) list.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" }); }, [open, active]);

  function show(next: boolean) {
    setOpen(next);
    setQuery("");
    setActive(Math.max(0, options.findIndex((option) => option.value === value[0])));
  }
  function choose(option: SearchOption) {
    const on = value.includes(option.value);
    if (multiple) return onChange(options.map((item) => item.value).filter((item) => item === option.value ? !on : value.includes(item)));
    onChange(on && clearable ? [] : [option.value]);
    show(false);
  }
  function press(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && found.length) { event.preventDefault(); setActive((active + step + found.length) % found.length); }
    if (event.key === "Enter") { event.preventDefault(); if (found[active]) choose(found[active]); }
  }
  return <Popover open={open} onOpenChange={show} modal>
    <PopoverTrigger asChild>
      <button id={id} type="button" disabled={disabled} data-slot="select-trigger" data-multi-select="" className={className} aria-label={`${label}: ${shown}`} aria-invalid={invalid || undefined} aria-describedby={describedBy}>
        <span className={chosen.length ? "" : "text-muted-foreground"}>{shown}</span><ChevronDown aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" collisionPadding={12} aria-label={label} data-search-select="">
      <input role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={found[active] ? `${listId}-${active}` : undefined} aria-label={`Search ${label.toLowerCase()}`} placeholder="Search" autoFocus autoComplete="off" value={query}
        onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={press} />
      <div ref={list} id={listId} role="listbox" aria-label={label} aria-multiselectable={multiple || undefined}>
        {found.map((option, index) => <div key={option.value} id={`${listId}-${index}`} role="option" aria-selected={value.includes(option.value)} data-active={index === active ? "" : undefined}
          onPointerMove={() => { if (index !== active) setActive(index); }} onClick={() => choose(option)}>
          <span><span>{option.label}</span>{option.detail && <small>{option.detail}</small>}</span>{value.includes(option.value) && <Check aria-hidden="true" />}
        </div>)}
        {!found.length && <p>Nothing found</p>}
      </div>
      {(multiple || clearable) && value.length > 0 && <button type="button" data-clear="" onClick={() => { onChange([]); if (!multiple) show(false); }}>Clear</button>}
    </PopoverContent>
  </Popover>;
}
