"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";

let current = "";
const listeners = new Set<() => void>();
const set = (name: string) => { current = name; listeners.forEach((listener) => listener()); };

/** Tells the trail at the top what the open record is called. */
export function PageName({ name }: { name: string }) {
  useLayoutEffect(() => { set(name); return () => set(""); }, [name]);
  return null;
}
export const usePageName = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => current, () => "");
