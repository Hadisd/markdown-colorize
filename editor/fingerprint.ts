// A short fingerprint of a document's text, used to find which file it came from.
//
// Orca gives a custom editor the file's text but not its path, and relative images need that path.
// The frame sends this fingerprint and the worker (src/worker) compares it with the Markdown files
// in the workspace. A byte order mark and line endings do not count, so the text Orca decoded and
// the file's own bytes compare equal. Shared by the frame and the worker.

export type Fingerprint = { length: number; hash: string }

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0')

const utf8Length = (text: string, start: number, hasCr: boolean): number => {
  const n = text.length
  let bytes = 0
  let i = start
  while (i < n) {
    let c = text.charCodeAt(i++)
    if (hasCr && c === 13) {
      if (i < n && text.charCodeAt(i) === 10) i++
      bytes += 1
      continue
    }
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff && i < n) {
      const lo = text.charCodeAt(i)
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        i++
        bytes += 4
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

/** Single-pass zero-allocation fingerprint, UTF-8 byte size, and line count of normalized text
 *  (leading BOM stripped, \r\n and \r treated as \n). */
export function textFingerprint(text: string): Fingerprint & { bytes: number; lines: number } {
  const n = text.length
  const start = n > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0
  const hasCr = text.includes('\r')
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  let orBits = 0
  let length = 0
  let lines = 0
  if (!hasCr) {
    length = n - start
    for (let i = start; i < n; i++) {
      const c = text.charCodeAt(i)
      orBits |= c
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
    }
    for (let i = text.indexOf('\n', start); i >= 0; i = text.indexOf('\n', i + 1)) lines++
  } else {
    let i = start
    while (i < n) {
      let c = text.charCodeAt(i++)
      if (c === 13) {
        if (i < n && text.charCodeAt(i) === 10) i++
        c = 10
      }
      if (c === 10) lines++
      orBits |= c
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
      length++
    }
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const bytes = orBits < 0x80 ? length : utf8Length(text, start, hasCr)
  return { length, hash: hex(h2) + hex(h1), bytes, lines }
}

/** The normalized text's size in UTF-8 bytes and its number of line breaks. The file holding the
 *  text is that size, plus one byte per break written \r\n and three for a byte order mark. */
export function textSize(text: string): { bytes: number; lines: number } {
  const n = text.length
  const start = n > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0
  const hasCr = text.includes('\r')
  let lines = 0
  if (!hasCr) {
    for (let i = text.indexOf('\n', start); i >= 0; i = text.indexOf('\n', i + 1)) lines++
    return { bytes: /[^\x00-\x7f]/.test(text.slice(start)) ? utf8Length(text, start, false) : n - start, lines }
  }
  let i = start
  let bytes = 0
  while (i < n) {
    let c = text.charCodeAt(i++)
    if (c === 13) {
      if (i < n && text.charCodeAt(i) === 10) i++
      lines++
      bytes += 1
      continue
    }
    if (c === 10) lines++
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff && i < n) {
      const lo = text.charCodeAt(i)
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        i++
        bytes += 4
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return { bytes, lines }
}

/** The normalized text's length and a 64-bit hash of it (two 32-bit lanes), as 16 hex digits. */
export function fingerprintText(text: string): Fingerprint {
  const n = text.length
  let i = n > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  let length: number
  if (!text.includes('\r')) {
    length = n - i
    for (; i < n; i++) {
      const c = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
    }
  } else {
    length = 0
    while (i < n) {
      let c = text.charCodeAt(i++)
      if (c === 13) {
        if (i < n && text.charCodeAt(i) === 10) i++
        c = 10
      }
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
      length++
    }
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return { length, hash: hex(h2) + hex(h1) }
}
