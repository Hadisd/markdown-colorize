// What the tests that run in a browser share (tools/test-browser.mjs).
import { createBlockPlacer } from '../editor/placeBlocks'

export const pause = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

export const equal = (got: unknown, want: unknown, what: string): void => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
}

/** An empty page to draw blocks in. */
export const page = () => {
  const scroll = document.createElement('div')
  const docEl = document.createElement('article')
  docEl.id = 'doc'
  scroll.append(docEl)
  document.body.append(scroll)
  return { scroll, docEl, placer: createBlockPlacer(docEl), close: () => scroll.remove() }
}

/** Runs the tests one after another and shows PASS with their names, or FAIL and why. */
export async function runAll(tests: Record<string, () => void | Promise<void>>): Promise<void> {
  try {
    for (const test of Object.values(tests)) await test()
    document.body.textContent = `PASS: ${Object.keys(tests).join(', ')}`
    document.documentElement.dataset.result = 'passed'
  } catch (error) {
    document.body.textContent = `FAIL: ${(error as Error).message}`
    document.documentElement.dataset.result = 'failed'
    console.error(error)
  }
}
