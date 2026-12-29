// A short fingerprint of a document's text, used to find which file it came from.
//
// Orca gives a custom editor the file's text but not its path, and relative images need that path.
// The frame sends this fingerprint and the worker (src/worker) compares it with the Markdown files
// in the workspace. A byte order mark and line endings do not count, so the text Orca decoded and
// the file's own bytes compare equal. Shared by the frame and the worker.

export type Fingerprint = {
  length: number
  /** 64 bits, in two halves, as 16 hex digits. */
  hash: string
  /** The size in UTF-8. The file that holds the text is this size, plus one byte for each line that
   *  ends with \r\n and three for a byte order mark. */
  bytes: number
  lines: number
}

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0')

export function fingerprintText(text: string): Fingerprint {
  const plain = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(/\r\n?/g, '\n')
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < plain.length; i++) {
    const c = plain.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  let lines = 0
  for (let i = plain.indexOf('\n'); i >= 0; i = plain.indexOf('\n', i + 1)) lines++
  return { length: plain.length, hash: hex(h2) + hex(h1), bytes: new TextEncoder().encode(plain).length, lines }
}
