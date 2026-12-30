"use client";

import { useEffect } from "react";

const open = new Set<object>();

/** True while a form on the page holds text nobody saved. */
export const hasUnsaved = () => open.size > 0;

/** Marks typed text as unsaved: closing the tab and following a link then ask first. */
export function useUnsaved(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const mark = {};
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    open.add(mark);
    addEventListener("beforeunload", warn);
    return () => { open.delete(mark); removeEventListener("beforeunload", warn); };
  }, [dirty]);
}
