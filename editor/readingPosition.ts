import { blockAt, firstShownBlockBelow, spanOf } from './blocks'
import { fingerprintText } from './fingerprint'
import { layOutAround } from './layOutLater'
import type { Location } from './locate'

export type ReadingPosition = { top: number; from: number; offset: number }
type Store = { get(key: string): Promise<unknown>; set(key: string, value: ReadingPosition): Promise<unknown> }

function readPosition(value: unknown): ReadingPosition | null {
  if (!value || typeof value !== 'object') return null
  const { top, from, offset } = value as ReadingPosition
  return Number.isFinite(top) && top >= 0 && Number.isInteger(from) && from >= 0 && Number.isFinite(offset)
    ? { top, from, offset } : null
}

/** The SDK exposes text, not a document id. Prefer a uniquely located file; never pick an
 * arbitrary path when identical documents exist. Unsaved/unlocated documents use a text key. */
export function documentIdentity(text: string, files: string[], root: string | null): string {
  const identity = files.length === 1 ? `file:${files[0]}` : `text:${root ?? ''}:${fingerprintText(text).hash}`
  return fingerprintText(identity).hash
}

export function positionKey(text: string, files: string[], root: string | null): string {
  return `reading-position:v1:${documentIdentity(text, files, root)}`
}

/** A frame can be destroyed on a tab switch. Save outside it, and restore a source block's
 * viewport offset rather than just pixels: images and Mermaid finish after the first draw. */
export function trackReadingPosition(options: {
  scroll: HTMLElement
  content: HTMLElement
  text: () => string
  store: Store
  locate: () => Promise<Location>
}): { dispose(): void } {
  const { scroll, content, text, store, locate } = options
  let key: string | null = null
  let anchor: ReadingPosition | null = null
  let restoring = false
  let interacted = false
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const overflowAnchor = scroll.style.overflowAnchor
  let writing = Promise.resolve()
  const capture = (): ReadingPosition => {
    const top = scroll.getBoundingClientRect().top
    const block = firstShownBlockBelow(content, top)
    return { top: scroll.scrollTop, from: (block && spanOf(block).from) || 0, offset: block ? block.getBoundingClientRect().top - top : 0 }
  }
  const save = (): void => {
    clearTimeout(timer)
    if (!key || !anchor) return
    const savedKey = key
    const saved = { ...anchor }
    // Serialize writes so a slow older write cannot replace the latest reading position.
    writing = writing.then(() => store.set(savedKey, saved)).then(() => {}, () => {})
  }
  const restore = (): void => {
    if (!restoring || !anchor || disposed || scroll.clientHeight === 0) return
    const found = blockAt(content, anchor.from, true)
    const block = found && !found.classList.contains('fold-hidden') && spanOf(found).from === anchor.from ? found : undefined
    if (block) layOutAround(block)
    const target = block
      ? scroll.scrollTop + block.getBoundingClientRect().top - scroll.getBoundingClientRect().top - anchor.offset
      : anchor.top
    scroll.scrollTop = Math.max(0, target)
  }
  // ResizeObserver already batches layout changes; an extra animation frame can be
  // throttled while a tab is in the background and leave the old offset visible.
  const observer = new ResizeObserver(restore)
  observer.observe(content)
  observer.observe(scroll)
  const onScroll = (): void => {
    if (disposed || scroll.clientHeight === 0) return
    // Layout can clamp the scroll offset too. Only explicit input ends restoration;
    // otherwise an image near the bottom could cancel it before later images arrive.
    if (restoring) return
    interacted = true // also covers find/outline and other programmatic navigation
    if (timer === undefined) flush()
    clearTimeout(timer)
    timer = setTimeout(() => { timer = undefined; flush() }, 150)
  }
  const onIntent = (): void => {
    interacted = true
    restoring = false
    scroll.style.overflowAnchor = overflowAnchor
  }
  /** Saves where the page is now. Also run when the tab goes away, which can come before its last scroll event. */
  const flush = (): void => {
    if (!restoring && interacted && scroll.clientHeight > 0) anchor = capture()
    save()
  }
  scroll.addEventListener('scroll', onScroll, { passive: true })
  // Stop before the default scroll/focus/edit action, including dragging the scrollbar.
  const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
  for (const name of events) document.addEventListener(name, onIntent, { capture: true, passive: true })
  window.addEventListener('pagehide', flush)
  const hidden = (): void => { if (document.hidden) flush() }
  document.addEventListener('visibilitychange', hidden)

  const initialText = text()
  void (async () => {
    // A worker failure still allows a text-keyed position.
    const { files, root } = await locate().catch((): Location => ({ files: [], root: null }))
    if (disposed) return
    key = positionKey(initialText, files, root)
    try {
      const saved = readPosition(await store.get(key))
      if (disposed) return
      if (!interacted && saved) {
        anchor = saved
        restoring = true
        scroll.style.overflowAnchor = 'none' // our source anchor owns layout compensation
        restore()
      } else if (anchor) save()
    } catch { /* Reading must still work when storage is unavailable. */ }
  })()

  return { dispose() {
    flush()
    disposed = true
    scroll.style.overflowAnchor = overflowAnchor
    observer.disconnect()
    clearTimeout(timer)
    scroll.removeEventListener('scroll', onScroll)
    for (const name of events) document.removeEventListener(name, onIntent, true)
    window.removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', hidden)
  } }
}
