"use client"

import { createContext, useContext, useEffect, useState, useTransition, type MouseEvent, type ReactNode } from "react"
import { usePathname, useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { AppLoader, LogoLoader } from "./motion"

const mark = <img src="/recruiting.svg" alt="" />
/** What the next page replaces: the part beside the settings list, everything beside the side panel, or the whole window. */
type Part = "section" | "page" | "app"
type Loads = { to: string | null; part: Part | null; open: (href: string, options?: { replace?: boolean; fresh?: boolean }) => void }
const Context = createContext<Loads>({ to: null, part: null, open: () => {} })
export const usePageLoads = () => useContext(Context)

const settings = /^\/settings(\/|$)/, workspace = /^\/(dashboard|jobs|applications|candidates|settings)(\/|$)/
const partOf = (from: string, to: string): Part => settings.test(from) && settings.test(to) ? "section" : workspace.test(from) && workspace.test(to) ? "page" : "app"

/** Follows every link to another page of the app, and shows the logo once that takes longer than a moment. */
export function PageLoads({ children }: { children: ReactNode }) {
  const router = useRouter(), path = usePathname()
  const [pending, start] = useTransition(), [to, setTo] = useState(""), [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!pending) return
    const wait = setTimeout(() => setSlow(true), 140)
    return () => { clearTimeout(wait); setSlow(false) }
  }, [pending])
  const open: Loads["open"] = (href, { replace = false, fresh = false } = {}) => {
    setTo(href.split(/[?#]/)[0])
    start(() => { if (replace) router.replace(href); else router.push(href); if (fresh) router.refresh() })
  }
  function follow(event: MouseEvent) {
    const link = (event.target as Element).closest?.<HTMLAnchorElement>("a[href]")
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    // A link to the same page only changes a filter or a place on it.
    if (link.target || link.hasAttribute("download") || link.origin !== location.origin || link.pathname === location.pathname || link.pathname.startsWith("/api/")) return
    event.preventDefault()
    open(link.pathname + link.search + link.hash)
  }
  const part = pending && slow && to !== path ? partOf(path, to) : null
  return <Context.Provider value={{ to: pending ? to : null, part, open }}>
    <div className="contents" onClickCapture={follow}>
      {part === "app" && <AppLoader mark={mark} label="Loading page" />}
      <div className={part === "app" ? "hidden" : "contents"}>{children}</div>
    </div>
  </Context.Provider>
}

/** The part of the window that the next page replaces. What was there stays mounted until the page has come. */
export function PagePart({ part, children }: { part: "section" | "page"; children: ReactNode }) {
  const loading = usePageLoads().part === part
  return <>
    {loading && <div data-page-loader="" data-shown="" className="grid min-h-[60dvh] min-w-0 flex-1 place-items-center"><LogoLoader mark={mark} label="Loading page" /></div>}
    <div className={loading ? "hidden" : "contents"}>{children}</div>
  </>
}

/** A tab or window that loads what it shows: the logo, or what went wrong with a way to try again. */
export function RecordLoad({ label, error, busy, again }: { label: string; error: string; busy?: boolean; again: () => void }) {
  if (error) return <div className="grid justify-items-start gap-3"><p role="alert" className="text-sm text-destructive">{error}</p><Button type="button" variant="outline" disabled={busy} onClick={again}>Try again</Button></div>
  return <div data-page-loader="" className="grid place-items-center py-12"><LogoLoader mark={mark} label={label} size="small" /></div>
}
