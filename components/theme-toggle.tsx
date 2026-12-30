"use client";
import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { themeKey } from "./theme";

function watchTheme(update: () => void) {
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function ThemeButton({ onClick }: { onClick: () => void }) {
  const dark = useSyncExternalStore(watchTheme, () => document.documentElement.classList.contains("dark"), () => false);
  const action = dark ? "Switch to light mode" : "Switch to dark mode";
  return <button type="button" onClick={onClick} aria-label={action} title={action}
    className="absolute right-3 top-3 grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:right-5 sm:top-5">
    <Moon size={18} aria-hidden="true" className="dark:hidden" />
    <Sun size={18} aria-hidden="true" className="hidden dark:block" />
  </button>;
}

export function ThemeToggle({ menu = false, iconOnly = false }: { menu?: boolean; iconOnly?: boolean }) {
  function toggle() {
    const dark = document.documentElement.classList.toggle("dark");
    try { localStorage.setItem(themeKey, dark ? "dark" : "light"); } catch { /* Device storage unavailable */ }
  }
  if (iconOnly) return <ThemeButton onClick={toggle} />;
  const label = <>
    <span className="flex items-center gap-2 dark:hidden"><Moon size={16} />Dark mode</span>
    <span className="hidden items-center gap-2 dark:flex"><Sun size={16} />Light mode</span>
  </>;
  return menu ? <DropdownMenu.Item onSelect={toggle}>{label}</DropdownMenu.Item>
    : <button type="button" className="rounded-md px-2 py-2 text-sm hover:bg-muted" onClick={toggle}>{label}</button>;
}
