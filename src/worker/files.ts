// The files of a workspace folder, so the worker can find the open document and images by name.
// Walked breadth first (files near the root come first), skipping .git, node_modules and common
// cache folders, and cached for a few seconds so a page's burst of image requests walks the folder once.
import { readdir } from 'node:fs/promises'
import path from 'node:path'

const SKIPPED = new Set(['node_modules', '.git', '.hg', '.svn', '.venv', '.cache', '.next', '.nuxt', '.turbo', '.orca'])

export type ListFiles = (root: string) => Promise<string[]>

export function createFileIndex({ maxEntries = 60_000, ttlMs = 10_000, now = Date.now } = {}): { list: ListFiles } {
  const cache = new Map<string, { at: number; files: Promise<string[]> }>()
  return {
    list(root) {
      const hit = cache.get(root)
      if (hit && now() - hit.at < ttlMs) {
        return hit.files
      }
      const files = walk(root, maxEntries).catch(() => [])
      cache.set(root, { at: now(), files })
      return files
    }
  }
}

const WALK_CONCURRENCY = 16

async function walk(root: string, maxEntries: number): Promise<string[]> {
  const files: string[] = []
  let level = [root]
  let seen = 0
  // Walk level-by-level in bounded parallel batches: keeps deterministic BFS order while avoiding serial I/O stalls.
  while (level.length > 0 && seen < maxEntries) {
    const nextLevel: string[] = []
    for (let i = 0; i < level.length && seen < maxEntries; i += WALK_CONCURRENCY) {
      const batch = level.slice(i, i + WALK_CONCURRENCY)
      const results = await Promise.all(batch.map((dir) => readdir(dir, { withFileTypes: true }).catch(() => null)))
      for (let b = 0; b < batch.length && seen < maxEntries; b++) {
        const entries = results[b]
        if (!entries) continue
        entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        const dir = batch[b]
        for (const entry of entries) {
          if (++seen > maxEntries) {
            break
          }
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) {
            if (!SKIPPED.has(entry.name.toLowerCase())) {
              nextLevel.push(full)
            }
          } else if (entry.isFile()) {
            files.push(full)
          }
        }
      }
    }
    level = nextLevel
  }
  return files
}

/** Whether `file` is `root` or inside it. */
export function isInside(file: string, root: string): boolean {
  const rel = path.relative(root, file)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

export const isMarkdownPath = (file: string): boolean => /\.(?:md|markdown|mdx)$/i.test(file)
