"use client";

import { usePageLoads } from "@/components/page-loads";
import { CircleUserRound, History, KeyRound, LoaderCircle, Mail, Monitor, Moon, Settings2, Sun, SunMoon, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ChoiceCards } from "@/components/choice-cards";
import { InlineText } from "@/components/inline-text";
import { PictureSetting } from "@/components/picture-setting";
import { SecretInput } from "@/components/secret-input";
import { SettingRow, SettingRows } from "@/components/setting-row";
import { themeKey } from "@/components/theme";
import { toast } from "@/components/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useOpenInView } from "@/lib/open-in-view";
import { send, SendError } from "@/lib/send";

const groups = [
  { name: "You", sections: [["profile", "Profile", CircleUserRound], ["password", "Password", KeyRound], ["appearance", "Appearance", SunMoon]] },
  { name: "Workspace", admin: true, sections: [["general", "General", Settings2], ["people", "People", Users], ["email", "Email", Mail], ["audit", "Activity", History]] },
] satisfies { name: string; admin?: boolean; sections: [string, string, LucideIcon][] }[];
export const settingsSections = Object.fromEntries(groups.flatMap((group) => group.sections.map(([key, label]) => [key, label]))) as Record<string, string>;

export function SettingsNav({ admin }: { admin: boolean }) {
  const here = usePathname(), { to } = usePageLoads(), path = to?.startsWith("/settings/") ? to : here, row = useRef<HTMLDivElement>(null);
  // Up to 1100 px the sections are one sideways row above the page. Beside it they would take the room a table needs.
  useOpenInView(row, "[aria-current=page]", path);
  return <nav aria-label="Settings" data-stick="" data-settings-nav="" className="max-w-full min-w-0 shrink-0 min-[1101px]:w-[206px]"><div ref={row} data-side-scroll="" className="flex gap-1 min-[1101px]:flex-col">
    {groups.filter((group) => admin || !group.admin).map((group) => <div key={group.name} role="group" aria-label={group.name} className="flex gap-0.5 min-[1101px]:mb-4 min-[1101px]:flex-col">
      <p className="hidden px-4 py-1 text-xs font-medium text-muted-foreground min-[1101px]:block">{group.name}</p>
      {group.sections.map(([key, label, Icon]) => <Button key={key} variant="ghost" asChild className="justify-start gap-3 font-medium text-muted-foreground aria-[current=page]:bg-(--nav-active) aria-[current=page]:text-foreground">
        <Link href={`/settings/${key}`} aria-current={path === `/settings/${key}` ? "page" : undefined}><Icon className="size-4" aria-hidden="true" />{label}</Link>
      </Button>)}
    </div>)}
  </div></nav>;
}

export function ProfileSettings({ name, email, role }: { name: string; email: string; role: string }) {
  const router = useRouter();
  return <SettingRows>
    <InlineText id="name" label="Name" help="Your team sees it beside everything you do." value={name} maxLength={120} autoComplete="name" onSave={async (text) => { await send("/api/profile", "PATCH", { name: text }); router.refresh(); }} />
    <SettingRow id="email" label="Email" help="You sign in with this address, so it can’t be changed here.">{email}</SettingRow>
    <SettingRow id="role" label="Role" help="An admin manages your role.">{role}</SettingRow>
  </SettingRows>;
}

export function PasswordSettings() {
  const [busy, setBusy] = useState(false), [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<{ field?: string; text: string } | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget, values = new FormData(form);
    setSaved(false);
    if (values.get("next") !== values.get("repeat")) { setProblem({ field: "repeat", text: "The two new passwords are not the same." }); return form.querySelector<HTMLInputElement>("#repeat")?.focus(); }
    setBusy(true); setProblem(null);
    try {
      await send("/api/profile/password", "POST", { current: values.get("current"), next: values.get("next") });
      form.reset();
      setSaved(true);
    } catch (error) {
      const field = error instanceof SendError ? String(error.details.field ?? "") : "";
      setProblem({ field, text: (error as Error).message });
      if (field) form.querySelector<HTMLInputElement>(`#${field}`)?.focus();
    } finally { setBusy(false); }
  }
  const wrong = (field: string) => problem?.field === field ? problem.text : undefined;
  const describe = (field: string) => ({ "aria-invalid": wrong(field) ? true : undefined, "aria-describedby": [`${field}-help`, wrong(field) && `${field}-error`].filter(Boolean).join(" ") });
  return <SettingRows onSubmit={submit} foot={<>
    <p role={problem && !problem.field ? "alert" : "status"} className={problem && !problem.field ? "text-destructive" : "text-muted-foreground"}>{problem && !problem.field ? problem.text : saved ? "Your new password is saved. Your other devices were signed out." : "Your other devices are signed out when you save."}</p>
    <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}Change password</Button>
  </>}>
    <SettingRow id="current" control="field" label="Current password" help="The one you signed in with." error={wrong("current")}><SecretInput id="current" name="current" autoComplete="current-password" maxLength={128} required {...describe("current")} /></SettingRow>
    <SettingRow id="next" control="field" label="New password" help="At least 12 characters." error={wrong("next")}><SecretInput id="next" name="next" autoComplete="new-password" minLength={12} maxLength={128} required {...describe("next")} /></SettingRow>
    <SettingRow id="repeat" control="field" label="Repeat the new password" help="So a typing mistake does not lock you out." error={wrong("repeat")}><SecretInput id="repeat" name="repeat" autoComplete="new-password" minLength={12} maxLength={128} required {...describe("repeat")} /></SettingRow>
  </SettingRows>;
}

const themes = [
  { value: "system", label: "Same as computer", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];
const watchTheme = (listener: () => void) => {
  const watch = new MutationObserver(listener);
  watch.observe(document.documentElement, { attributeFilter: ["class"] });
  addEventListener("theme-choice", listener);
  return () => { watch.disconnect(); removeEventListener("theme-choice", listener); };
};
const savedTheme = () => { try { return localStorage.getItem(themeKey) ?? "system"; } catch { return "system"; } };

export function AppearanceSettings() {
  const theme = useSyncExternalStore(watchTheme, savedTheme, () => "system");
  function choose(next: string) {
    try { if (next === "system") localStorage.removeItem(themeKey); else localStorage.setItem(themeKey, next); } catch { /* It then lasts for this visit. */ }
    document.documentElement.classList.toggle("dark", next === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : next === "dark");
    dispatchEvent(new Event("theme-choice"));
  }
  return <SettingRows><SettingRow id="theme" control="wide" label="Theme" help="Only on this device."><ChoiceCards legend="Theme" options={themes} value={theme} onChange={choose} /></SettingRow></SettingRows>;
}

export function GeneralSettings({ name, logo }: { name: string; logo: string | null }) {
  const router = useRouter();
  return <SettingRows>
    <InlineText id="workspace-name" label="Company name" help="Applicants read it on your careers page and in every email." value={name} maxLength={120} autoComplete="organization" onSave={async (text) => { await send("/api/workspace", "PATCH", { name: text }); router.refresh(); }} />
    <PictureSetting id="logo" label="Logo" help="Shown wherever your company is named, also on the careers page and in emails. A picture of up to 20 MB." picture={logo} letter={name}
      onSave={async (file) => { await (file ? send("/api/workspace/logo", "PUT", file) : send("/api/workspace/logo", "DELETE")); router.refresh(); }} />
  </SettingRows>;
}

export function EmailSettings({ from, own }: { from: string | null; own: string }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function test() {
    setBusy(true); setError("");
    try { await send("/api/workspace/test-email", "POST"); toast(`Test email sent to ${own}`); } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  if (!from) return <SettingRows>
    <SettingRow id="state" label="Email" help="This app cannot send any email yet."><Badge variant="secondary" data-status-badge="warning">Off</Badge></SettingRow>
    <SettingRow id="turn-on" control="wide" label="How to turn it on" help="Whoever publishes this app opens it in Neander, chooses a sending address there and publishes it again. Then this page shows the address.">{null}</SettingRow>
    <SettingRow id="meanwhile" control="wide" label="What to do until then" help="People can apply as usual. Under People you can copy invitation and password links and share them yourself. Rejected candidates get no email from here, so write to them from your own mailbox.">{null}</SettingRow>
  </SettingRows>;
  return <SettingRows>
    <SettingRow id="state" label="Email" help="Invitations, password links and messages to candidates."><Badge variant="secondary" data-status-badge="success">On</Badge></SettingRow>
    <SettingRow id="from" label="Sent from" help="Chosen in Neander by whoever publishes this app.">{from}</SettingRow>
    <SettingRow id="test" label="Test email" help={`Goes to you, ${own}.`} error={error}><Button type="button" variant="outline" disabled={busy} onClick={() => void test()}>{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}Send test email</Button></SettingRow>
  </SettingRows>;
}

/** Old addresses such as /staff#staff-1 keep the part after the #, so the row is found and shown. */
export function ShowRow() {
  useEffect(() => { const id = location.hash.slice(1); if (id) document.getElementById(id)?.scrollIntoView({ block: "center" }); }, []);
  return null;
}
