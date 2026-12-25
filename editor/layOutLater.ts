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

const activeCancel = new WeakMap<HTMLElement, () => void>()

const scheduleIdle = (cb: () => void): number =>
  typeof requestIdleCallback === 'function' ? requestIdleCallback(cb, { timeout: 200 }) : window.setTimeout(cb, 16)

const cancelIdle = (id: number): void => {
  if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id)
  else clearTimeout(id)
}

/** To be called before the page is measured, when it is shown from its top. */
export function layOutLater(docEl: HTMLElement): void {
  activeCancel.get(docEl)?.()
  activeCancel.delete(docEl)
  const parts = Array.from(docEl.children).slice(FIRST_PARTS)
  if (parts.length === 0) return
  for (const part of parts) part.classList.add('later')
  let rafId = 0
  let idleId = 0
  let stopped = false
  const done = new AbortController()
  const stop = (): void => {
    if (stopped) return
    stopped = true
    done.abort()
    if (rafId) cancelAnimationFrame(rafId)
    if (idleId) cancelIdle(idleId)
    rafId = idleId = 0
    if (activeCancel.get(docEl) === stop) activeCancel.delete(docEl)
  }
  const show = (count: number): void => {
    for (const part of parts.splice(0, count)) part.classList.remove('later')
  }
  const finish = (): void => {
    stop()
    show(parts.length)
  }
  activeCancel.set(docEl, stop)
  for (const name of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(name, finish, { capture: true, passive: true, signal: done.signal })
  }
  let count = 2
  const step = (): void => {
    idleId = 0
    if (stopped || parts.length === 0) {
      stop()
      return
    }
    const start = performance.now()
    show(count)
    docEl.getBoundingClientRect() // lays them out now, so that the time it takes is known
    const elapsed = Math.max(1, performance.now() - start)
    count = Math.max(1, Math.round(count * Math.min(4, STEP_MS / elapsed)))
    if (parts.length > 0 && !stopped) idleId = scheduleIdle(step)
    else stop()
  }
  rafId = requestAnimationFrame(() => {
    rafId = 0
    if (!stopped && parts.length > 0) idleId = scheduleIdle(step)
  })
}
