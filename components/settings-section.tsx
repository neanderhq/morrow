import type { ReactNode } from "react";

export function SettingsSection({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return <section aria-labelledby="section-title" className="flex min-w-0 flex-1 flex-col gap-3">
    <div data-page-enter=""><div><h2 id="section-title" className="text-lg font-semibold tracking-normal">{title}</h2>{text && <p className="text-sm text-muted-foreground">{text}</p>}</div>
    {children}</div>
  </section>;
}
