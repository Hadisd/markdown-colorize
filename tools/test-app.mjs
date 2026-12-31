// Runs the whole editor in headless Chrome with real key presses (tests/app), and the pages of tests/*.browser.ts.
// `npm run test:app -- paste` runs only the tests with "paste" in their name. CHROME names the browser to use.
import { availableParallelism } from 'node:os'
import { startChrome, wait } from '../tests/app/chrome.mjs'
import { createActions } from '../tests/app/page.mjs'
import { serve, TEST_PAGES } from './serve.mjs'

const MAX_BROWSERS = 8
const PAGE_MS = 40_000
const CASE_MS = 15_000
const STUCK = 'the page does not answer'
const GROUPS = ['typing', 'emptyCode', 'erasing', 'clipboard', 'joining', 'items', 'places', 'science', 'clicks', 'focus', 'outside', 'random']

const wanted = process.argv[2] ?? ''
const queue = []
for (const group of GROUPS) {
  const { default: collect } = await import(`../tests/app/${group}.mjs`)
  collect((name, text, steps, want) => {
    queue.push({ name: `${group}: ${name}`, limit: CASE_MS, run: (t) => runCase(t, text, steps, want) })
  })
}
// The long ones first, so that no browser is left waiting for them at the end.
for (const page of TEST_PAGES) queue.unshift({ name: `page: ${page}`, limit: PAGE_MS, run: (t) => runPage(t, page) })
const tests = queue.filter(({ name }) => name.includes(wanted))

const show = (text) => JSON.stringify(text)
/** What is wrong with the file after a test, or null. */
function compare(file, want) {
  if (typeof want === 'function' ? want(file) : file === want) return null
  if (typeof want === 'function') return `got  ${show(file)}\n  want ${want}`
  let at = 0
  while (at < file.length && file[at] === want[at]) at++
  const from = Math.max(0, at - 25)
  return `got  ${show(file.slice(from, from + 100))}\n  want ${show(want.slice(from, from + 100))}`
}
async function runCase(t, text, steps, want) {
  await t.open(text)
  await steps(t)
  return compare(await t.file(), want)
}
async function runPage(t, page) {
  await t.goTo(`${address}/${page}`)
  for (;;) {
    const result = await t.evaluate('document.documentElement.dataset.result && document.body.textContent').catch(() => null)
    if (result) return result.startsWith('PASS') ? null : result
    await wait(50)
  }
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1)) // closes the browsers too
const { address, pages, close } = await serve()
const started = Date.now()
const failed = []
let next = 0
/** Takes tests from the list until there are none left. */
async function work(id) {
  const place = { url: () => `${address}/app-${id}`, set page(html) { pages.set(`/app-${id}`, html) } }
  let chrome = await startChrome()
  while (next < tests.length) {
    const { name, run, limit } = tests[next++]
    chrome.errors.length = 0
    const t = { ...createActions(chrome, place), goTo: chrome.open }
    const problem = await Promise.race([
      run(t).catch((error) => error.message),
      new Promise((resolve) => setTimeout(resolve, limit, STUCK).unref())
    ])
    if (problem || chrome.errors.length > 0) failed.push(`${name}\n  ${problem ?? chrome.errors[0]}`)
    if (problem === STUCK) {
      await chrome.stop()
      chrome = await startChrome()
    }
  }
  await chrome.stop()
}
const browsers = Math.min(MAX_BROWSERS, Math.ceil(availableParallelism() / 2), tests.length)
await Promise.all(Array.from({ length: browsers }, (_, id) => work(id)))
close()
for (const text of failed) console.log(`FAIL ${text}`)
console.log(`${tests.length - failed.length} of ${tests.length} passed in ${((Date.now() - started) / 1000).toFixed(0)} s, ${browsers} browsers`)
process.exitCode = failed.length > 0 ? 1 : 0
