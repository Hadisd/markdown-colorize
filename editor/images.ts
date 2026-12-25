// Images for the page. The frame can load nothing itself (no files, no network), so the plugin's
// worker (src/worker/main.ts) finds the open file, reads the image next to it or downloads a web
// one, and sends it back in base64 chunks, which become a blob: URL here.
//
// render.ts draws each image as a placeholder with its address in data-img; showImages swaps the
// placeholder for the picture once it arrives, and puts it back if the picture goes away.
import { askLocation, type Location } from './locate'

type Answer =
  | { status: 'missing' }
  | { status: 'unchanged'; etag: string }
  | { status: 'data'; mime: string; size: number; etag: string; data: string; done: boolean }
type Request = (name: string, input: Record<string, unknown>) => Promise<unknown>

// A file shown in the last few seconds is reused as is; after that the worker is asked whether it
// changed (same etag: keep it), so an image someone rewrites shows up on the next redraw. Web
// images still used by the page are reused, so redraws do not download them again.
const RECHECK_MS = 4000
// A picture that could not be found is asked about again after this long, not on every redraw.
const RETRY_MS = 15_000
// The same for the document's own file: looking for it walks every workspace.
const RELOCATE_MS = 60_000
// Long enough for anything still showing an old copy to be redrawn.
const REVOKE_MS = 30_000
const PARALLEL = 4

const isRemote = (src: string): boolean => /^https?:\/\//i.test(src)

/** True for an SVG whose root gives no width of its own (only a viewBox, or a percentage). Such a
 *  picture has no natural size, so in the shrink-to-fit caption box it took the caption's width;
 *  it is drawn as wide as the page instead, as GitHub does. */
export const svgFillsWidth = (head: Uint8Array): boolean => {
  const tag = /<svg\b[^>]*>/i.exec(new TextDecoder().decode(head.subarray(0, 16384)))?.[0]
  return !!tag && !/\swidth\s*=\s*["']?\s*[\d.]+\s*(?:px|em|ex|rem|pt|pc|cm|mm|in)?\s*["'\s/>]/i.test(tag)
}

// No return type: `new Uint8Array(n)` infers the ArrayBuffer-backed kind a Blob accepts.
const decode = (data: string) => {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

type ImageLoader = {
  /** Keep the images used by the page; release the rest, including unfinished requests. */
  retain(sources: Iterable<string>): void
  /** Drop cached web images, misses and pending requests (for when the remoteImages setting changes). */
  resetRemote(): void
  /** The picture for `src` when one is already here; it may be rechecked by `load`. */
  cached(src: string): string | null
  /** Whether the picture for `src` should fill the page's width (see svgFillsWidth). */
  fills(src: string): boolean
  /** The document's file is known now, and images were added to its folder: looks again for missing ones. */
  foundAt(location: Location): void
  /** A picture just saved as `src`: shown from memory, without reading it back. */
  remember(src: string, etag: string, picture: Blob, head: Uint8Array): void
  /** A blob: URL for `src`, or null when the worker cannot find it. */
  load(src: string): Promise<string | null>
}

export function createImageLoader(deps: {
  request: Request
  /** The document's text as Orca has it, line endings and all, to find its file. */
  text: () => string
  now?: () => number
  createUrl?: (blob: Blob) => string
  revokeUrl?: (url: string) => void
  maxEntries?: number
  maxTotalBytes?: number
}): ImageLoader {
  const { request, text, now = Date.now, maxEntries = 64, maxTotalBytes = 64 * 1024 * 1024 } = deps
  const createUrl = deps.createUrl ?? ((blob: Blob) => URL.createObjectURL(blob))
  const revokeUrl = deps.revokeUrl ?? ((url: string) => URL.revokeObjectURL(url))
  const entries = new Map<string, { url: string; etag: string; checkedAt: number; size: number; fills: boolean }>()
  const misses = new Map<string, number>()
  type Job = { cancelled: boolean; promise: Promise<string | null> }
  const pending = new Map<string, Job>()
  let retained: Set<string> | null = null
  /** Saved pictures whose Markdown is not on the page yet: kept until it has been. */
  const fresh = new Set<string>()
  let totalBytes = 0

  const scheduleRevoke = (url: string): void => {
    const timer = setTimeout(() => revokeUrl(url), REVOKE_MS)
    ;(timer as unknown as { unref?: () => void }).unref?.()
  }
  const forget = (src: string): void => {
    const entry = entries.get(src)
    if (entry) {
      entries.delete(src)
      totalBytes -= entry.size
      revokeUrl(entry.url)
    }
  }
  const trim = (keep: string): void => {
    for (const src of entries.keys()) {
      if (entries.size <= maxEntries && totalBytes <= maxTotalBytes) break
      // Displayed pictures stay valid; their memory is released when they leave the page.
      if (src !== keep && !retained?.has(src) && !fresh.has(src)) forget(src)
    }
  }

  let where: Location | null = null
  let whereAt = 0
  let locating: Promise<Location> | null = null
  const locate = (): Promise<Location> => {
    if (where && (where.files.length > 0 || now() - whereAt < RELOCATE_MS)) {
      return Promise.resolve(where)
    }
    locating ??= (async () => {
      let found: Location = { files: [], root: null }
      try {
        found = await askLocation(request, text())
      } catch (error) {
        console.warn('[Markdown Colorize] could not find the open file for its images', error)
      }
      where = found
      whereAt = now()
      return found
    })().finally(() => {
      locating = null
    })
    return locating
  }

  let active = 0
  const waiting: (() => void)[] = []
  const queued = async <T>(job: () => Promise<T>): Promise<T> => {
    if (active >= PARALLEL) {
      await new Promise<void>((resolve) => waiting.push(resolve))
    }
    active++
    try {
      return await job()
    } finally {
      active--
      waiting.shift()?.()
    }
  }

  const keep = (src: string, etag: string, picture: Blob, head: Uint8Array): string => {
    const url = createUrl(picture)
    const replaced = entries.get(src)
    totalBytes += picture.size - (replaced?.size ?? 0)
    entries.delete(src)
    const fills = /svg/i.test(picture.type) && svgFillsWidth(head)
    entries.set(src, { url, etag, checkedAt: now(), size: picture.size, fills })
    trim(src)
    if (replaced) {
      scheduleRevoke(replaced.url)
    }
    return url
  }

  const fetchImage = async (src: string, wanted: () => boolean): Promise<string | null> => {
    if (!wanted()) return null
    const previous = entries.get(src)
    const base = { src, ...(isRemote(src) ? { files: [], root: null } : await locate()) }
    if (!wanted()) return null
    const ask = async (offset: number, etag: string | null): Promise<Answer> =>
      ((await request('colorize.image', { ...base, offset, etag })) as Answer | null) ?? { status: 'missing' }

    let first = await ask(0, previous?.etag ?? null)
    if (!wanted()) return null
    if (first.status === 'unchanged' && previous) {
      if (entries.get(src) === previous) {
        previous.checkedAt = now()
        return previous.url
      }
      first = await ask(0, null) // the old cache entry was evicted while this request was in flight
      if (!wanted()) return null
    }
    if (first.status !== 'data') {
      return null
    }
    const chunks = [decode(first.data)]
    let received = chunks[0].length
    let done = first.done
    while (!done && received < first.size) {
      const next = await ask(received, null)
      if (!wanted()) return null
      if (next.status !== 'data' || next.etag !== first.etag) {
        return null // the file changed between chunks; the next redraw starts over
      }
      const chunk = decode(next.data)
      if (chunk.length === 0) {
        break
      }
      chunks.push(chunk)
      received += chunk.length
      done = next.done
    }
    if (received !== first.size || !done) return null
    return keep(src, first.etag, new Blob(chunks, { type: first.mime }), chunks[0])
  }

  return {
    retain(sources) {
      retained = new Set(sources)
      for (const src of retained) fresh.delete(src)
      for (const src of entries.keys()) {
        if (!retained.has(src) && !fresh.has(src)) forget(src)
      }
      for (const src of misses.keys()) {
        if (!retained.has(src)) misses.delete(src)
      }
      for (const [src, job] of pending) {
        if (!retained.has(src)) {
          job.cancelled = true
          pending.delete(src)
        }
      }
    },
    resetRemote() {
      for (const [src, entry] of Array.from(entries)) {
        if (isRemote(src)) {
          entries.delete(src)
          totalBytes -= entry.size
          scheduleRevoke(entry.url)
        }
      }
      for (const src of Array.from(misses.keys())) {
        if (isRemote(src)) misses.delete(src)
      }
      for (const [src, job] of Array.from(pending)) {
        if (isRemote(src)) {
          job.cancelled = true
          pending.delete(src)
        }
      }
    },
    cached: (src) => entries.get(src)?.url ?? null,
    fills: (src) => entries.get(src)?.fills ?? false,
    remember(src, etag, picture, head) {
      misses.delete(src)
      if (!retained?.has(src)) fresh.add(src)
      keep(src, etag, picture, head)
    },
    foundAt(location) {
      if (location.files.length > 0) where = location
      misses.clear()
    },
    load(src) {
      if (retained && !retained.has(src)) return Promise.resolve(null)
      const entry = entries.get(src)
      if (entry && (isRemote(src) || now() - entry.checkedAt < RECHECK_MS)) {
        entries.delete(src)
        entries.set(src, entry) // most recently used last
        return Promise.resolve(entry.url)
      }
      const missed = misses.get(src)
      if (!entry && missed !== undefined && now() - missed < RETRY_MS) {
        return Promise.resolve(null)
      }
      let job = pending.get(src)
      if (!job) {
        const added: Job = { cancelled: false, promise: Promise.resolve(null) }
        added.promise = queued(() => fetchImage(src, () => !added.cancelled))
          .catch(() => null)
          .then((url) => {
            if (added.cancelled) return null
            if (url === null) {
              const gone = entries.get(src)
              entries.delete(src)
              if (gone) totalBytes -= gone.size
              misses.set(src, now())
              if (misses.size > maxEntries) misses.delete(misses.keys().next().value!)
              if (gone) {
                scheduleRevoke(gone.url)
              }
            } else {
              misses.delete(src)
            }
            return url
          })
          .finally(() => {
            if (pending.get(src) === added) pending.delete(src)
          })
        pending.set(src, added)
        job = added
      }
      return job.promise
    }
  }
}

const SIZE = /^\d{1,4}(?:px|%)?$/

// Keeps each displayed image's wrapper and original placeholder so a recheck can restore the
// placeholder if the file goes away or web images are turned off.
const shownImages = new WeakMap<HTMLImageElement, { el: HTMLElement; placeholder: HTMLElement }>()

const restorePlaceholder = (el: HTMLElement, placeholder: HTMLElement): void => {
  delete placeholder.dataset.imgWait
  if (el.isConnected) {
    el.replaceWith(placeholder)
  }
}

/** The picture, with its alt text as a caption below it (badges and empty alt text have none).
 *  The same markup as render.ts draws for a data: image. */
const pictureFor = (placeholder: HTMLElement, url: string, fills: boolean): { el: HTMLElement; img: HTMLImageElement } => {
  const badge = placeholder.classList.contains('badge')
  const alt = placeholder.dataset.alt ?? ''
  const img = document.createElement('img')
  img.className = badge ? 'md-img badge-img' : 'md-img'
  img.alt = alt
  img.dataset.img = placeholder.dataset.img ?? ''
  // As attributes, the way GitHub draws them: with a width the height follows the picture's shape
  // (.md-img has height: auto), so a narrow page shrinks it without stretching it. A height alone
  // is a style, since height: auto would ignore the attribute.
  const w = placeholder.dataset.w && SIZE.test(placeholder.dataset.w) ? placeholder.dataset.w.replace(/px$/, '') : ''
  const h = placeholder.dataset.h && SIZE.test(placeholder.dataset.h) ? placeholder.dataset.h.replace(/px$/, '') : ''
  if (w) {
    img.setAttribute('width', w)
    if (h) {
      img.setAttribute('height', h)
    }
  } else if (h) {
    img.style.height = /\d$/.test(h) ? `${h}px` : h
  }
  // A size written in the page wins over filling the width.
  const fill = fills && !w && !h
  if (fill) img.classList.add('fill')
  img.src = url
  let el: HTMLElement = img
  if (!badge && alt.trim()) {
    el = document.createElement('span')
    el.className = fill ? 'md-fig fill' : 'md-fig'
    const caption = document.createElement('span')
    caption.className = 'md-cap'
    caption.textContent = alt.trim()
    el.append(img, caption)
  }
  shownImages.set(img, { el, placeholder })
  // Not a picture after all (a web page behind a .png address): back to the placeholder.
  img.addEventListener('error', () => restorePlaceholder(el, placeholder), { once: true })
  return { el, img }
}

/** Swaps every image placeholder under `root` for its picture as it arrives. With `recheck` (a
 *  redraw of the page), pictures already shown are asked for again too, so one rewritten on disk
 *  appears even though a redraw keeps the blocks that did not change. */
export function showImages(root: HTMLElement, loader: ImageLoader, recheck = false): void {
  // Fast check using live class collections: avoids scanning thousands of blocks on text-only documents.
  const hasAny =
    root.getElementsByClassName('img-ph').length > 0 ||
    root.getElementsByClassName('badge').length > 0 ||
    root.getElementsByClassName('md-img').length > 0
  if (!hasAny) {
    loader.retain([])
    return
  }
  const nodes = root.querySelectorAll<HTMLElement>('[data-img]')
  if (nodes.length === 0) {
    loader.retain([])
    return
  }
  loader.retain(Array.from(nodes, (node) => node.dataset.img ?? ''))
  // A block restored after editing can hold an older URL for an image that was reloaded meanwhile.
  for (const img of root.querySelectorAll<HTMLImageElement>('img.md-img[data-img]')) {
    const src = img.dataset.img ?? ''
    const url = loader.cached(src)
    if (url && img.getAttribute('src') !== url) img.src = url
    if (recheck && src) {
      void loader.load(src).then((next) => {
        if (!img.isConnected) return
        const shown = shownImages.get(img)
        if (next) {
          if (img.getAttribute('src') !== next) img.src = next
          if (shown) {
            const fill = loader.fills(src) && !shown.placeholder.dataset.w && !shown.placeholder.dataset.h
            img.classList.toggle('fill', fill)
            if (shown.el !== img) shown.el.classList.toggle('fill', fill)
          }
        } else if (shown) {
          restorePlaceholder(shown.el, shown.placeholder)
        }
      })
    }
  }
  for (const placeholder of root.querySelectorAll<HTMLElement>('.img-ph[data-img], .badge[data-img]')) {
    const src = placeholder.dataset.img ?? ''
    // A redraw asks again for a placeholder it kept (its image was missing before, or went away).
    if (!src || (placeholder.dataset.imgWait && !recheck)) {
      continue
    }
    placeholder.dataset.imgWait = '1'
    const cached = loader.cached(src)
    let shown: { el: HTMLElement; img: HTMLImageElement | null } = { el: placeholder, img: null }
    if (cached) {
      shown = pictureFor(placeholder, cached, loader.fills(src))
      placeholder.replaceWith(shown.el)
    }
    void loader.load(src).then((url) => {
      if (!shown.el.isConnected) {
        return
      }
      if (url && shown.img) {
        if (shown.img.getAttribute('src') !== url) {
          shown.img.src = url
        }
        const fill = loader.fills(src) && !placeholder.dataset.w && !placeholder.dataset.h
        shown.img.classList.toggle('fill', fill)
        if (shown.el !== shown.img) shown.el.classList.toggle('fill', fill)
      } else if (url) {
        const picture = pictureFor(placeholder, url, loader.fills(src))
        shown.el.replaceWith(picture.el)
      } else if (shown.img) {
        restorePlaceholder(shown.el, placeholder)
      }
    })
  }
}
