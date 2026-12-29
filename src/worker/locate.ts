// Finds the file an editor frame has open. Orca gives the frame the text but not the path, so the
// frame sends a fingerprint of the text (editor/fingerprint.ts), and this looks for Markdown files
// of its size whose text has the same fingerprint. Every copy is returned (the same README in
// several worktrees is common); images are looked up next to each in turn.
import { readFile, stat } from 'node:fs/promises'
import { fingerprintText, type Fingerprint } from '../../editor/fingerprint'
import { isMarkdownPath, type ListFiles } from './files'

const BOM_BYTES = 3
const MAX_MATCHES = 8
const STAT_BATCH = 32

/** `roots` in search order (the focused workspace first); the first root with a match wins. */
export async function locateDocument(options: {
  roots: string[]
  fingerprint: Fingerprint
  listFiles: ListFiles
}): Promise<{ root: string; files: string[] } | null> {
  const { roots, fingerprint: { length, hash, bytes, lines }, listFiles } = options
  const maxBytes = bytes + lines + BOM_BYTES
  for (const root of roots) {
    const markdown = (await listFiles(root)).filter(isMarkdownPath)
    const files: string[] = []
    for (let i = 0; i < markdown.length && files.length < MAX_MATCHES; i += STAT_BATCH) {
      const batch = markdown.slice(i, i + STAT_BATCH)
      const sizes = await Promise.all(batch.map((file) => stat(file).then((s) => s.size, () => -1)))
      for (let j = 0; j < batch.length; j++) {
        if (sizes[j] < bytes || sizes[j] > maxBytes) {
          continue
        }
        let text: string
        try {
          text = await readFile(batch[j], 'utf8')
        } catch {
          continue
        }
        const other = fingerprintText(text)
        if (other.length === length && other.hash === hash) {
          files.push(batch[j])
          if (files.length >= MAX_MATCHES) {
            break
          }
        }
      }
    }
    if (files.length > 0) {
      return { root, files }
    }
  }
  return null
}
