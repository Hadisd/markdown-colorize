// Which file the open document is. Orca gives the frame the text but not the path, so the plugin's
// worker looks for the file with that text (src/worker/locate.ts).
import { fingerprintText, textSize } from './fingerprint'

/** The files the document may be, and its workspace. */
export type Location = { files: string[]; root: string | null }

/** What the worker answered, checked; a failed lookup is no file. */
export function readLocation(result: unknown): Location {
  const r = result as { files?: unknown; root?: unknown } | null | undefined
  return {
    files: Array.isArray(r?.files) ? r.files.filter((f): f is string => typeof f === 'string') : [],
    root: typeof r?.root === 'string' ? r.root : null
  }
}

export const askLocation = async (request: (name: string, input: Record<string, unknown>) => Promise<unknown>, text: string): Promise<Location> =>
  readLocation(await request('colorize.locate', { ...fingerprintText(text), ...textSize(text) }))
