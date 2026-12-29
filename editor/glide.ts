// Goes to a heading smoothly. The browser can do that as well, but it moves the page without waiting for what comes into
// view to be drawn: over a long way, most of what it shows is blank.
import { firstShownBlockBelow } from './blocks'
import { fillView, jump } from './inView'

/** Of a longer way only the start and the end are gone: between them the page would go by too fast to be read. */
const LONGEST_PX = 4000

/** Scrolls until what `find` gives is at the top of the view, or the page ends. */
export function glide(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  /** Looked for again each time: the page may be drawn anew on the way. */
  find: () => Element | null
  landed: () => void
}): {
  /** Leaves the page where it is. */
  stop(): void
  /** Goes the rest of the way at once. */
  land(): void
} {
  const { scroll, docEl, find, landed } = o
  const placeOf = (el: Element): number => scroll.scrollTop + el.getBoundingClientRect().top - scroll.getBoundingClientRect().top
  // Both ends are measured each time, by what stands there: the heights on the way may have been guesses.
  const here = firstShownBlockBelow(docEl, scroll.getBoundingClientRect().top)
  const [from, above] = [scroll.scrollTop, here ? scroll.scrollTop - placeOf(here) : 0]
  const startOf = (): number => (here?.isConnected ? placeOf(here) + above : from)
  const endOf = (target: Element): number => Math.min(placeOf(target), scroll.scrollHeight - scroll.clientHeight)
  /** The part of the way from `a` to `b` that is gone. */
  const wayFrom = (a: number, b: number): number => Math.max(-LONGEST_PX, Math.min(LONGEST_PX, b - a))

  const [began, target] = [performance.now(), find()]
  const ms = !target || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 10 * Math.sqrt(Math.abs(wayFrom(from, endOf(target))))
  let frame = 0
  let over = false
  const stop = (): void => {
    cancelAnimationFrame(frame)
    over = true
  }
  /** Goes to where the page is at `time`, from 0 to 1. */
  const go = (time: number): void => {
    const target = find()
    if (!target) return stop()
    const gone = (1 - Math.cos(Math.PI * time)) / 2 // slow at both ends
    const move = (): void => {
      const [a, b] = [startOf(), endOf(target)]
      scroll.scrollTop = time < 0.5 ? a + wayFrom(a, b) * gone : b - wayFrom(a, b) * (1 - gone)
    }
    if (time < 0.5) move()
    else jump(target, time < 1 ? move : () => target.scrollIntoView({ block: 'start' }))
    fillView(docEl)
    if (time < 1) {
      frame = requestAnimationFrame(() => go(Math.min(1, (performance.now() - began) / ms)))
      return
    }
    stop()
    landed()
  }
  go(ms > 0 ? 0 : 1)
  return { stop, land() { if (!over) go(1) } }
}
