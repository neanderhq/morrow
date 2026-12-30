"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Check } from "lucide-react";

let current: { id: number; text: string } | null = null;
const listeners = new Set<() => void>();
const publish = (next: typeof current) => { current = next; listeners.forEach((listener) => listener()); };

/** One short line about something that worked. Problems stay where they happened instead. */
export const toast = (text: string) => publish({ id: (current?.id ?? 0) + 1, text });

export const clearToast = () => publish(null);

export function Toaster() {
  const shown = useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => current, () => null);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => publish(null), 4000);
    return () => clearTimeout(timer);
  }, [shown]);
  return <div role="status" data-toast-place="">{shown && <p key={shown.id} data-toast=""><Check aria-hidden="true" />{shown.text}</p>}</div>;
}
