import { useRef } from "react"

type Handler = ((event: Event) => void) | undefined

/** Windows open from state here, without a trigger of their own, so they remember what had the keyboard and give it back. A menu row is gone by then: its menu's button stands in. */
export function useFocusReturn(onOpen: Handler, onClose: Handler) {
  const from = useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus(event: Event) {
      const at = document.activeElement as HTMLElement | null
      const menu = at?.closest('[role="menu"]')?.getAttribute("aria-labelledby")
      from.current = menu ? document.getElementById(menu) : at
      onOpen?.(event)
    },
    onCloseAutoFocus(event: Event) {
      onClose?.(event)
      if (event.defaultPrevented || !from.current?.isConnected || from.current === document.body) return
      event.preventDefault()
      from.current.focus()
    },
  }
}
