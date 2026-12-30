import { useEffect, type RefObject } from "react"

/** A row that scrolls sideways shows its open entry in the middle, as far as it goes. */
export function useOpenInView(row: RefObject<HTMLElement | null>, open: string, key: unknown) {
  useEffect(() => {
    const box = row.current, entry = box?.querySelector<HTMLElement>(open)
    if (box && entry) box.scrollLeft += entry.getBoundingClientRect().left - box.getBoundingClientRect().left - (box.clientWidth - entry.offsetWidth) / 2
  }, [row, open, key])
}
