// Laying out a long file takes longer than all else about opening it, and most of it is out of sight. The
// first frame leaves out the parts below the first screens (`.later` in styles.ts); they follow in short
// steps while nothing else happens, or all at once when the reader clicks or presses a key.

/** Parts laid out at once: about what a tall screen holds. One that is seen is laid out all the same. */
const FIRST_PARTS = 1
/** How long a step should take. Each has a cost of its own, which grows with the page: not too short. */
const STEP_MS = 80
/** Steps wait until the page has not been scrolled for this long. */
const SCROLL_PAUSE_MS = 250

/** Lays out the part `blk` is in and those beside it, when the page is about to be scrolled there without the
 *  reader doing anything: they would come a frame later. */
export function layOutAround(blk: Element): void {
  const part = blk.closest('.part')
  for (const near of [part?.previousElementSibling, part, part?.nextElementSibling]) near?.classList.remove('later')
}

const activeCancel = new WeakMap<HTMLElement, () => void>()

const scheduleIdle = (cb: () => void): number =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout: 200 }) : window.setTimeout(cb, 16)

const cancelIdle = (id: number): void => {
  if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id)
  else clearTimeout(id)
}

/** To be called before the page is measured, when it is shown from its top. */
export function layOutLater(docEl: HTMLElement): void {
  inSteps(docEl, Array.from(docEl.children).slice(FIRST_PARTS) as HTMLElement[])
}

/** Runs `change`, which gives the page other colors and moves nothing. The parts out of sight keep their
 *  height and take the colors after it, in steps: all at once, a long page would stand still for it. */
export function recolor(scroll: HTMLElement, docEl: HTMLElement, change: () => void): void {
  const view = scroll.getBoundingClientRect()
  const hidden = Array.from(docEl.children, (part) => ({ part: part as HTMLElement, box: part.getBoundingClientRect() }))
    // To the next part, not to its own end: a part left out has no margin below it.
    .map((it, i, all) => ({ ...it, height: (all[i + 1]?.box.top ?? it.box.bottom) - it.box.top }))
    .filter(({ part, box }) => !part.classList.contains('later') && (box.bottom < view.top - view.height || box.top > view.bottom + view.height))
  for (const { part, height } of hidden) part.style.containIntrinsicHeight = `${height}px`
  change()
  inSteps(docEl, [...hidden.map(({ part }) => part), ...docEl.querySelectorAll<HTMLElement>('.part.later')])
}

/** Leaves `parts` out of the next frame, and lays them out after it. */
function inSteps(docEl: HTMLElement, parts: HTMLElement[]): void {
  activeCancel.get(docEl)?.()
  activeCancel.delete(docEl)
  if (parts.length === 0) return
  for (const part of parts) part.classList.add('later')
  let rafId = 0
  let idleId = 0
  let pauseId = 0
  let scrolledAt = -Infinity
  let stopped = false
  const done = new AbortController()
  const stop = (): void => {
    if (stopped) return
    stopped = true
    done.abort()
    cancelAnimationFrame(rafId)
    clearTimeout(pauseId)
    if (idleId) cancelIdle(idleId)
    if (activeCancel.get(docEl) === stop) activeCancel.delete(docEl)
  }
  const show = (count: number): void => {
    for (const part of parts.splice(0, count)) {
      part.classList.remove('later')
      part.style.containIntrinsicHeight = ''
    }
  }
  const finish = (): void => {
    stop()
    show(parts.length)
  }
  activeCancel.set(docEl, stop)
  for (const name of ['pointerdown', 'keydown']) {
    window.addEventListener(name, finish, { capture: true, passive: true, signal: done.signal })
  }
  // A part scrolled into view is laid out by the browser. The others wait, or they would hold up the scrolling.
  for (const name of ['wheel', 'touchmove']) {
    window.addEventListener(name, () => { scrolledAt = performance.now() }, { capture: true, passive: true, signal: done.signal })
  }
  let count = 2
  const step = (): void => {
    idleId = 0
    if (parts.length === 0) {
      stop()
      return
    }
    const start = performance.now()
    if (start - scrolledAt < SCROLL_PAUSE_MS) {
      pauseId = window.setTimeout(next, SCROLL_PAUSE_MS)
      return
    }
    show(count)
    docEl.getBoundingClientRect() // lays them out now, so that the time it takes is known
    const elapsed = Math.max(1, performance.now() - start)
    count = Math.max(1, Math.round(count * Math.min(4, STEP_MS / elapsed)))
    if (parts.length > 0) next()
    else stop()
  }
  const next = (): void => { idleId = scheduleIdle(step) }
  rafId = requestAnimationFrame(next)
}
