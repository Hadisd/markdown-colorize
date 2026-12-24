// Saves a pasted or dropped image beside the open document. The frame sends the bytes in parts (one
// message holds 64 KB), several at a time, and then asks for the file to be written. It goes in the folder the
// document's other images are in, else in an images folder already there, else in a new one. Nothing
// is ever overwritten, and nothing is written outside a local workspace or in a .git folder.
import { lstat, mkdir, open, readFile, realpath, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { isInside } from './files'
import { imageEtag, imageMime } from './local'

export const MAX_SAVED_BYTES = 16 * 1024 * 1024
/** Uploads kept at a time; an abandoned one is dropped when newer ones need its place. */
const MAX_UPLOADS = 4
const FOLDERS = ['images', 'img', 'assets']
const MAX_NAMES = 1000

export type SaveAnswer =
  | { status: 'more' }
  /** `src` is the file's address as the document writes it; `etag` as colorize.image gives it. */
  | { status: 'saved'; src: string; etag: string }
  /** unknown: the document's file was not found; copies: it may be one of several, in different folders. */
  | { status: 'failed'; reason: 'unknown' | 'copies' | 'image' | 'write' }

type Place = { files: string[]; roots: string[] }

const failed = (reason: 'unknown' | 'copies' | 'image' | 'write'): SaveAnswer => ({ status: 'failed', reason })
const inGit = (file: string): boolean => file.split(/[\\/]/).some((part) => part.toLowerCase() === '.git')

/** A file name that needs no escaping in Markdown: letters, digits, dots, dashes and underscores. */
export function safeName(name: string): { base: string; ext: string } | null {
  const file = name.normalize('NFC').split(/[\\/]/).pop() ?? ''
  const ext = path.extname(file).toLowerCase()
  if (!imageMime(file)) {
    return null
  }
  const base = file.slice(0, -ext.length).replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-').replace(/^[.-]+|[.-]+$/g, '')
  return { base: Array.from(base).slice(0, 60).join('') || 'image', ext }
}

/** `dir` when it is a folder really inside a workspace. */
async function usable(dir: string, roots: string[]): Promise<string | null> {
  const info = await stat(dir).catch(() => null)
  const real = info?.isDirectory() ? await realpath(dir).catch(() => null) : null
  if (!real || inGit(dir) || inGit(real) || !roots.some((r) => isInside(dir, r))) {
    return null
  }
  const realRoots = await Promise.all(roots.map((r) => realpath(r).catch(() => r)))
  return realRoots.some((r) => isInside(real, r)) ? dir : null
}

async function folderFor(home: string, wanted: string | null, roots: string[]): Promise<string | null> {
  if (!(await usable(home, roots))) {
    return null
  }
  for (const name of [...(wanted === null ? [] : [wanted]), ...FOLDERS]) {
    const dir = await usable(path.resolve(home, name), roots)
    if (dir) {
      return dir
    }
  }
  const dir = path.join(home, FOLDERS[0])
  await mkdir(dir, { recursive: true })
  return usable(dir, roots)
}

/** Writes a new file in `dir`: name.png, else name-1.png... The same picture already there is used as it is. */
async function writeNew(dir: string, { base, ext }: { base: string; ext: string }, bytes: Uint8Array): Promise<string | null> {
  for (let n = 0; n < MAX_NAMES; n++) {
    const file = path.join(dir, `${base}${n ? `-${n}` : ''}${ext}`)
    let handle
    try {
      handle = await open(file, 'wx') // fails when anything has this name, a link included
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error
      const info = await lstat(file).catch(() => null)
      if (info?.isFile() && info.size === bytes.length && (await readFile(file)).equals(bytes)) {
        return file
      }
      continue
    }
    try {
      await handle.writeFile(bytes)
      await handle.close()
      return file
    } catch (error) {
      await handle.close().catch(() => {})
      await rm(file, { force: true }) // half a picture
      throw error
    }
  }
  return null
}

export function createImageSaver() {
  /** The parts that came so far, by their offset: they may come in any order. */
  const uploads = new Map<string, Map<number, Buffer>>()

  /** With `data`, keeps one part of the upload `id`; without, writes the file. */
  return async function save(args: Record<string, unknown>, place: Place): Promise<SaveAnswer> {
    const { id, name, data, offset, size, dir } = args
    if (typeof id !== 'string' || !Number.isInteger(size) || (size as number) <= 0 || (size as number) > MAX_SAVED_BYTES) {
      return failed('image')
    }
    if (typeof data === 'string') {
      const part = Buffer.from(data, 'base64')
      if (!Number.isInteger(offset) || (offset as number) < 0 || part.length === 0 || (offset as number) + part.length > (size as number)) {
        return failed('write')
      }
      let parts = uploads.get(id)
      if (!parts) {
        if (uploads.size >= MAX_UPLOADS) uploads.delete(uploads.keys().next().value!)
        uploads.set(id, (parts = new Map()))
      }
      parts.set(offset as number, part)
      return { status: 'more' }
    }
    const parts = [...(uploads.get(id) ?? [])].sort(([a], [b]) => a - b)
    uploads.delete(id)
    const safe = typeof name === 'string' ? safeName(name) : null
    if (!safe) {
      return failed('image')
    }
    let received = 0
    for (const [at, part] of parts) {
      if (at !== received) break
      received += part.length
    }
    if (received !== size) {
      return failed('write') // a part is missing
    }

    const there = await Promise.all(place.files.map((f) => stat(f).then((s) => s.isFile(), () => false)))
    const homes = [...new Set(place.files.filter((_, i) => there[i]).map((f) => path.dirname(f)))]
    if (homes.length !== 1) {
      return failed(homes.length === 0 ? 'unknown' : 'copies')
    }
    try {
      const folder = await folderFor(homes[0], typeof dir === 'string' && dir.length <= 1024 && !path.isAbsolute(dir) ? dir : null, place.roots)
      const file = folder && (await writeNew(folder, safe, Buffer.concat(parts.map(([, part]) => part))))
      if (!file) {
        return failed('write')
      }
      const src = path.relative(homes[0], file).split(path.sep).map(encodeSegment).join('/')
      const { mtimeMs, size: written } = await stat(file)
      return { status: 'saved', src, etag: imageEtag(mtimeMs, written) }
    } catch {
      return failed('write')
    }
  }
}

/** A folder's name in a Markdown address: letters stay readable, what would end the address does not. */
const encodeSegment = (segment: string): string =>
  segment.replace(/[^\p{L}\p{M}\p{N}._~@+-]/gu, (c) => (/[()]/.test(c) ? `%${c.charCodeAt(0).toString(16)}` : encodeURIComponent(c)))
