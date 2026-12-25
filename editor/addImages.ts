// Pasting or dropping an image: the plugin's worker saves it beside the document (src/worker/save.ts)
// and its Markdown goes in the text.
import { shownBlocks } from './blocks'
import { createDropLine, placeAt } from './dropLine'
import type { Location } from './locate'
import { createSender, type Request } from './sender'

/** Orca takes at most 64 KB in one message, and base64 makes 4 characters of 3 bytes. */
export const PART_BYTES = 48_000
/** Parts sent in 10 seconds, of the 110 messages the page may send (sender.ts): the rest are left for
 *  what else it asks. The first 4 MB go at full speed, what is over that at about 0.4 MB a second. */
const PARTS_BUDGET = 90
const PARALLEL = 4
const MAX_MB = 16

const EXTENSIONS: Record<string, string> = {
  'image/apng': 'apng', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/gif': 'gif', 'image/jpeg': 'jpg', 'image/png': 'png',
  'image/svg+xml': 'svg', 'image/vnd.microsoft.icon': 'ico', 'image/webp': 'webp', 'image/x-icon': 'ico'
}

const imagesIn = (files: Iterable<File> | undefined): File[] => Array.from(files ?? []).filter((f) => f.type.startsWith('image/'))

/** The images a paste is for. Copied cells of a spreadsheet come as text and as a picture of them: that
 *  is text. A file manager gives the files' paths as the text: that is the files. Exported for tests. */
export function pastedImages(text: string, files: File[]): File[] {
  const images = imagesIn(files)
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '')
  return lines.every((line) => images.some((f) => f.name !== '' && line.trim().endsWith(f.name))) ? images : []
}

/** The name to save under, and the alt text. A picture that was copied, not a file, has no name of its own. */
export function namesFor(file: { name: string; type: string }, now: Date): { name: string; alt: string } | null {
  const ext = EXTENSIONS[file.type]
  if (!ext) return null
  if (file.name === '' || /^image\.\w+$/i.test(file.name)) {
    const two = (n: number): string => String(n).padStart(2, '0')
    const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`
    return { name: `image-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.${ext}`, alt: '' }
  }
  const stem = file.name.replace(/\.[^.]*$/, '')
  return {
    name: /\.(apng|avif|bmp|gif|ico|jpe?g|png|svg|webp)$/i.test(file.name) ? file.name : `${stem}.${ext}`,
    alt: stem.replace(/[[\]\\|<>`*_\s-]+/g, ' ').trim()
  }
}

/** The folder most images of the document are in, relative to it ('' beside it), or null. */
export function usualFolder(sources: string[]): string | null {
  const counts = new Map<string, number>()
  for (const src of sources) {
    if (!src || /^(?:[a-z][a-z0-9+.-]*:|[/\\#])/i.test(src)) continue
    const at = src.split(/[?#]/)[0].lastIndexOf('/')
    let dir = src.slice(0, Math.max(0, at))
    try {
      dir = decodeURIComponent(dir)
    } catch { /* not encoded */ }
    counts.set(dir, (counts.get(dir) ?? 0) + 1)
  }
  let best: string | null = null
  for (const [dir, n] of counts) if (best === null || n > counts.get(best)!) best = dir
  return best
}

const bytesToBase64 = (bytes: Uint8Array): string => {
  // Chunk to stay well below engine call-stack argument limits (instead of spreading 48k args at once).
  const CHUNK = 8192
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

/** Sends the bytes in parts, a few at a time. Exported for tests. */
export async function sendParts(send: Request, id: string, bytes: Uint8Array, progress: (done: number) => void = () => {}): Promise<void> {
  let next = 0
  let done = 0
  const lane = async (): Promise<void> => {
    while (next < bytes.length) {
      const offset = next
      next += PART_BYTES
      const part = bytes.subarray(offset, offset + PART_BYTES)
      const answer = (await send('colorize.saveImage', { id, size: bytes.length, offset, data: bytesToBase64(part) })) as { status?: unknown } | null
      if (answer?.status !== 'more') {
        next = bytes.length // the other lanes stop too
        throw new Error('refused')
      }
      done += part.length
      progress(done / bytes.length)
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, lane))
}

const REASONS: Record<string, string> = {
  unknown: 'Image not saved: this file was not found in your workspaces',
  copies: 'Image not saved: identical copies of this file are in different folders',
  image: 'Image not saved: this kind of image is not supported'
}

/** Puts the images' Markdown in the text; done once it is there. */
type Put = (images: string[]) => void | Promise<void>

export function mountImageAdding(o: {
  scroll: HTMLElement
  docEl: HTMLElement
  canEdit: boolean
  request: Request
  /** Which file the document is now. */
  locate: () => Promise<Location>
  say: (message: string) => void
  /** Whether nothing may go above the first block (front matter). */
  topIsFixed: () => boolean
  /** What takes the Markdown of images pasted now; null when nothing on the page is chosen. */
  pasteInto: () => Put | null
  /** Closes whatever is being edited, for a drop. */
  closeOpen: () => void
  /** Puts the images in a block of their own above `next`, or at the end. */
  addAbove: (next: HTMLElement | null, images: string[]) => void | Promise<void>
  /** A picture was saved as `src`. */
  saved: (src: string, etag: string, picture: Blob, head: Uint8Array) => void
}): void {
  const { scroll, docEl } = o
  const send = createSender(o.request, { messages: PARTS_BUDGET })

  const save = async (file: File, located: Promise<Location>, label: string): Promise<{ src: string; alt: string }> => {
    const names = namesFor(file, new Date())
    if (!names) throw new Error(REASONS.image)
    if (file.size > MAX_MB * 1024 * 1024) throw new Error(`Image not saved: it is larger than ${MAX_MB} MB`)
    if (file.size === 0) throw new Error('Image not saved: it is empty')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const id = crypto.randomUUID()
    const dir = usualFolder(Array.from(docEl.querySelectorAll<HTMLElement>('[data-img]'), (n) => n.dataset.img ?? ''))
    let shown = ''
    await sendParts(send, id, bytes, (done) => {
      const text = `${label} ${Math.floor(done * 10) * 10}%`
      if (bytes.length > 1024 * 1024 && text !== shown) o.say((shown = text))
    })
    const answer = (await send('colorize.saveImage', { ...(await located), id, size: bytes.length, name: names.name, dir })) as
      { status?: unknown; src?: unknown; etag?: unknown; reason?: unknown } | null
    if (answer?.status !== 'saved' || typeof answer.src !== 'string') {
      throw new Error(REASONS[String(answer?.reason)] ?? 'Image not saved: its folder could not be written to')
    }
    o.saved(answer.src, String(answer.etag), file, bytes)
    return { src: answer.src, alt: names.alt }
  }

  /** Saves the images one after the other and hands over the Markdown of those that were saved. */
  const add = async (files: File[], put: Put): Promise<void> => {
    const saved: { src: string; alt: string }[] = []
    let problem = ''
    const located = o.locate() // looks for the file while the parts are sent
    located.catch(() => {}) // reported below, by the image that needed it
    for (const [i, file] of files.entries()) {
      const label = files.length > 1 ? `Saving image ${i + 1} of ${files.length}…` : 'Saving image…'
      o.say(label)
      try {
        saved.push(await save(file, located, label))
      } catch (error) {
        problem = error instanceof Error && error.message.startsWith('Image not saved') ? error.message : 'Image not saved: the plugin could not be reached'
      }
    }
    if (saved.length > 0) await put(saved.map(({ src, alt }) => `![${alt}](${src})`))
    o.say(problem || (saved.length > 1 ? `Saved ${saved.length} images` : `Saved ${decodeURIComponent(saved[0].src)}`))
  }

  // Before the block editor and the browser take the paste or the drop.
  document.addEventListener('paste', (event) => {
    if (!o.canEdit || (event.target as Element | null)?.closest?.('input, textarea')) return
    const files = pastedImages(event.clipboardData?.getData('text/plain') ?? '', Array.from(event.clipboardData?.files ?? []))
    if (files.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    const put = o.pasteInto()
    if (put) void add(files, put)
    else o.say('Click where the image should go, then paste')
  }, true)

  const line = createDropLine(scroll, docEl)
  const hasImage = (event: DragEvent): boolean =>
    o.canEdit && Array.from(event.dataTransfer?.items ?? []).some((i) => i.kind === 'file' && i.type.startsWith('image/'))
  const blocks = (): HTMLElement[] => shownBlocks(docEl).filter((b) => !b.classList.contains('blk-empty'))
  const target = (all: HTMLElement[], y: number): number => Math.max(o.topIsFixed() ? 1 : 0, placeAt(all, y))
  // The line moves once a frame, and only when the pointer or the page did; dragover comes more often.
  let frame = 0
  let over = { y: -1, top: -1 }
  const hide = (): void => {
    cancelAnimationFrame(frame)
    frame = 0
    over = { y: -1, top: -1 }
    line.hide()
  }
  document.addEventListener('dragover', (event) => {
    if (!hasImage(event)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer!.dropEffect = 'copy'
    const y = event.clientY
    if (frame || (y === over.y && scroll.scrollTop === over.top)) return
    frame = requestAnimationFrame(() => {
      frame = 0
      over = { y, top: scroll.scrollTop }
      const all = blocks()
      line.show(all, target(all, y))
    })
  }, true)
  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget === null) hide() // left the window
  }, true)
  document.addEventListener('drop', (event) => {
    hide()
    if (!hasImage(event)) return
    event.preventDefault()
    event.stopPropagation()
    const files = imagesIn(event.dataTransfer?.files)
    const all = blocks()
    const at = target(all, event.clientY)
    const fromEnd = all.length - at
    o.closeOpen() // may draw blocks again: the place is found by counting
    const now = blocks()
    const next = now.length === all.length ? now[at] : now[now.length - fromEnd]
    if (files.length > 0) void add(files, (images) => o.addAbove(next ?? null, images))
  }, true)
}
