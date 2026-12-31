// The heading you are reading, marked in the outline, and jumps to a heading or a note.
import { countBefore } from './blocks'
import { glide } from './glide'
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
  // The entry just clicked stays marked until the page scrolls on: near the end of a file, or in one that fits
  // the screen, its heading cannot reach the top. `top` is where the page is once it is there.
  let picked: { id: string; top?: number } | null = null
  const byId = (id: string): HTMLElement | null => document.getElementById(ANCHOR_PREFIX + id)
  const update = (): void => {
    cancelAnimationFrame(spyFrame)
    spyFrame = requestAnimationFrame(() => {
      if (outline.hidden) {
        return
      }
      if (picked && (picked.top === undefined || Math.abs(scroll.scrollTop - picked.top) < 1) && byId(picked.id)) {
        mark(picked.id)
        return
      }
      picked = null
      const box = scroll.getBoundingClientRect()
      const line = box.top + 24
      // At the very end the last headings can never reach the top, so any one in view counts.
      const atEnd = scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2
      const isBelow = (el: Element): boolean => {
        const { top } = el.getBoundingClientRect()
        return top > line && !(atEnd && top < box.bottom)
      }
      // The headings the outline lists, which have a # anchor; an <h2 id="..."> written in HTML has none.
      headings ??= Array.from(docEl.querySelectorAll<HTMLElement>(':is(h1, h2, h3, h4, h5, h6) > a.anchor'), (a) => a.parentElement as HTMLElement)
        .filter((h) => !h.closest('.fold-hidden')) // a folded section's headings have no place on screen
      const shown = headings.filter((h) => h.isConnected) // not the one being edited
      // The last part that starts above the line, and its headings: the parts out of sight are not laid out.
      const part = docEl.children[countBefore(docEl.children, isBelow) - 1]
      let at = part ? countBefore(shown, (h) => !part.contains(h) && (part.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) - 1 : 0
      while (part?.contains(shown[at]) && isBelow(shown[at])) at--
      const reading = shown[Math.max(0, at)] // above the first heading, the first one is marked
      mark(reading?.id.slice(ANCHOR_PREFIX.length) ?? '')
    })
  }
  scroll.addEventListener('scroll', update, { passive: true })
  let gliding: ReturnType<typeof glide> | undefined
  // The reader takes over: the page stays where it is then. With a key, it is where it was going first.
  for (const name of ['wheel', 'touchmove', 'pointerdown']) {
    scroll.addEventListener(name, () => {
      gliding?.stop()
      if (!picked || picked.top !== undefined) return
      picked = null
      update()
    }, { capture: true, passive: true })
  }
  window.addEventListener('keydown', () => gliding?.land(), { capture: true })

  /** Scrolls to the heading, note or equation `id` names (or the top of the page when empty). */
  const goTo = (id: string): void => {
    o.beforeJump() // the block being edited closes first: that can move the heading
    gliding?.stop()
    if (id === '') {
      picked = null
      gliding = glide({ scroll, docEl, find: () => docEl, landed: update })
      return
    }
    try {
      id = decodeURIComponent(id)
    } catch {
      // a bare % (#100%): the id as written
    }
    // As on GitHub, #Install also finds #install.
    const target = byId(id) ?? byId(id.toLowerCase())
    if (!target) return
    o.reveal(target)
    const to: { id: string; top?: number } = (picked = { id: target.id.slice(ANCHOR_PREFIX.length) })
    const landed = (): void => {
      to.top = scroll.scrollTop
      update()
    }
    // The label of an equation is in the middle of its formula: all of that is shown.
    const find = (): HTMLElement | null => byId(to.id)?.closest<HTMLElement>('.math-block') ?? byId(to.id)
    gliding = glide({ scroll, docEl, find, landed })
    update()
  }
  return { changed: () => { headings = null }, update, goTo }
}
