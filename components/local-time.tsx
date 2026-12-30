"use client";

import { useSyncExternalStore } from "react";

const never = () => () => undefined;

/** A moment in the reader's own time zone. The full time shows on hover. */
export function LocalTime({ value, day = false }: { value: string | Date; day?: boolean }) {
  const date = new Date(value);
  // The server cannot know the zone, so it writes UTC and the browser corrects it at once.
  const here = useSyncExternalStore(never, () => true, () => false);
  const zone = here ? undefined : "UTC";
  const full = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(date);
  return <time dateTime={date.toISOString()} title={full}>{day ? new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: zone }).format(date) : full}</time>;
}
