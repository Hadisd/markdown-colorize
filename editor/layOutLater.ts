// Laying out a long file takes longer than all else about opening it, and most of it is out of sight. The
// first frame leaves out the parts below the first screens (`.later` in styles.ts); they follow in short
// steps while nothing else happens, or all at once when the reader does something.

/** Parts laid out at once: about what a tall screen holds. One that is seen is laid out all the same. */
const FIRST_PARTS = 1
/** How long a step should take. Each has a cost of its own, which grows with the page: not too short. */
const STEP_MS = 80

/** Lays out the part `blk` is in and those beside it, when the page is about to be scrolled there without the
 *  reader doing anything: they would come a frame later. */
export function layOutAround(blk: Element): void {
  const part = blk.closest('.part')
  for (const near of [part?.previousElementSibling, part, part?.nextElementSibling]) near?.classList.remove('later')
}

/** To be called before the page is measured, when it is shown from its top. */
export function layOutLater(docEl: HTMLElement): void {
  const parts = Array.from(docEl.children).slice(FIRST_PARTS)
  if (parts.length === 0) return
  for (const part of parts) part.classList.add('later')
  const show = (count: number): void => {
    for (const part of parts.splice(0, count)) part.classList.remove('later')
  }
  const done = new AbortController()
  const finish = (): void => {
    done.abort()
    show(parts.length)
  }
  for (const name of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(name, finish, { capture: true, passive: true, signal: done.signal })
  }
  let count = 2
  const step = (): void => {
    const start = performance.now()
    show(count)
    docEl.getBoundingClientRect() // lays them out now, so that the time it takes is known
    count = Math.max(1, Math.round(count * Math.min(4, STEP_MS / (performance.now() - start))))
    if (parts.length > 0) requestIdleCallback(step, { timeout: 200 })
    else done.abort()
  }
  requestAnimationFrame(() => requestIdleCallback(step, { timeout: 200 }))
}
