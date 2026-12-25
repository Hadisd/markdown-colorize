// The heading you are reading, marked in the outline, and jumps to a heading or a note.
import { countBefore } from './blocks'
import { layOutAround } from './layOutLater'
import { ANCHOR_PREFIX } from './vendor/render.js'

export function trackHeading(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  outline: HTMLElement
  /** Marks a heading in the outline. */
  mark: (id: string) => void
  /** Opens a folded section before jumping into it. */
  reveal: (node: Node) => void
  beforeJump: () => void
}): {
  /** The page changed, or folds did: looks for its headings again when they are needed next. */
  changed(): void
  /** The outline changed: marks the heading again. */
  update(): void
  goTo(id: string): void
} {
  const { scroll, docEl, outline, mark } = o
  let spyFrame = 0
  let headings: HTMLElement[] | null = null
  // The entry just clicked stays marked until the page scrolls: near the end of a file, or in one
  // that fits the screen, its heading cannot reach the top.
  let picked: { id: string; top: number; onTheWay: boolean } | null = null
  const update = (): void => {
    cancelAnimationFrame(spyFrame)
    spyFrame = requestAnimationFrame(() => {
      if (outline.hidden) {
        return
      }
      const arrived = picked !== null && Math.abs(scroll.scrollTop - picked.top) < 1
      if (picked && arrived) picked.onTheWay = false
      if (picked && (arrived || picked.onTheWay) && document.getElementById(ANCHOR_PREFIX + picked.id)) {
        mark(picked.id)
        return
      }
      picked = null
      const box = scroll.getBoundingClientRect()
      const line = box.top + 24
      // At the very end the last headings can never reach the top, so any one in view counts.
      const atEnd = scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2
      // The headings the outline lists, which have a # anchor; an <h2 id="..."> written in HTML has none.
      headings ??= Array.from(docEl.querySelectorAll<HTMLElement>(':is(h1, h2, h3, h4, h5, h6) > a.anchor'), (a) => a.parentElement as HTMLElement)
        .filter((h) => !h.closest('.fold-hidden')) // a folded section's headings have no place on screen
      const shown = headings.filter((h) => h.isConnected) // not the one being edited
      const above = countBefore(shown, (h) => {
        const top = h.getBoundingClientRect().top
        return top > line && !(atEnd && top < box.bottom)
      })
      const reading = shown[Math.max(0, above - 1)] // above the first heading, the first one is marked
      mark(reading?.id.slice(ANCHOR_PREFIX.length) ?? '')
    })
  }
  scroll.addEventListener('scroll', update, { passive: true })
  scroll.addEventListener('scrollend', () => {
    if (picked) picked.onTheWay = false // stopped short, by the wheel or a key
    update()
  })

  /** Scrolls to the heading or note `id` names (or the top of the page when empty). */
  const goTo = (id: string): void => {
    o.beforeJump() // the block being edited closes first: that can move the heading
    if (id === '') {
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      scroll.scrollTo({ top: 0, behavior: still ? 'auto' : 'smooth' })
      picked = null
      update()
      return
    }
    try {
      id = decodeURIComponent(id)
    } catch {
      // a bare % (#100%): the id as written
    }
    // As on GitHub, #Install also finds #install.
    const target = document.getElementById(ANCHOR_PREFIX + id) ?? document.getElementById(ANCHOR_PREFIX + id.toLowerCase())
    if (!target) return
    o.reveal(target)
    layOutAround(target)
    // Jump there to learn how far it can scroll, then go back and glide.
    const from = scroll.scrollTop
    target.scrollIntoView({ block: 'start' })
    const top = scroll.scrollTop
    scroll.scrollTop = from
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    scroll.scrollTo({ top, behavior: still ? 'auto' : 'smooth' })
    picked = { id: target.id.slice(ANCHOR_PREFIX.length), top, onTheWay: top !== from }
    update()
  }
  return { changed: () => { headings = null }, update, goTo }
}
