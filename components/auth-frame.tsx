import { ThemeToggle } from "@/components/theme-toggle";
import type { ReactNode } from "react";

/** Shared frame for sign-in, setup, reset and invitation screens. */
export function AuthFrame({ title, description, children, signIn = false }: { signIn?: boolean; title: string; description?: ReactNode; children: ReactNode }) {
  return <main data-sign-in={signIn || undefined} className="grid min-h-screen place-items-center bg-[#f5f5f5] px-5 py-10 dark:bg-background">
    {signIn && <ThemeToggle iconOnly />}
    <div className="grid w-[min(100%,440px)] gap-7">
      <div className="flex items-center justify-center gap-3">
        <span data-ui="brand-mark" data-auth="" aria-hidden="true"><img src="/recruiting.svg" alt="" data-brand-mark="" className="size-full rounded-lg" /></span><span data-ui="brand-name">Neander Recruiting</span>
      </div>
      <section data-slot="card" className="min-w-0 rounded-2xl border bg-card p-8 text-card-foreground shadow-[0_1px_2px_rgb(0_0_0/0.04)] [&_[data-slot=input]]:h-11 [&_[data-slot=input]]:bg-background">
        <h1 className="text-2xl font-semibold tracking-[-0.025em]">{title}</h1>
        {description && <p className="mt-2.5 text-sm leading-[1.6] text-muted-foreground">{description}</p>}
        <div className="mt-7">{children}</div>
      </section>
      <p className="text-center text-xs text-muted-foreground">A private workspace for your recruiting team.</p>
      {!signIn && <div className="text-center"><ThemeToggle /></div>}
    </div>
  </main>;
}

/** Full-width dark primary action used on every auth screen. */
export const authSubmitClass = "min-h-11 w-full bg-[#171717] text-white hover:bg-[#2e2e2e] active:bg-[#2e2e2e]";

/** Divider section for the screen's other actions. Inside a `gap-5` form, pass `inForm` so the space above stays 24px. */
export function AuthLinks({ children, inForm = false }: { children: ReactNode; inForm?: boolean }) {
  return <div className={`${inForm ? "mt-1" : "mt-6"} grid gap-3 border-t pt-6`}>{children}</div>;
}
