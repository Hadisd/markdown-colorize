// A headless Chrome driven over its debugging port: real key presses, clicks and drags in the real editor.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'chrome.exe']
const PLACES = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe']
const DOWNLOADS = join(homedir(), '.agent-browser', 'browsers')

/** Chrome or Chromium: the one CHROME names, else the first one found. */
export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME
  const onPath = (process.env.PATH ?? '').split(delimiter).flatMap((dir) => NAMES.map((name) => join(dir, name)))
  const downloaded = existsSync(DOWNLOADS) ? readdirSync(DOWNLOADS).map((dir) => join(DOWNLOADS, dir, 'chrome')) : []
  const found = [...onPath, ...PLACES, ...downloaded].find((file) => existsSync(file))
  if (!found) throw new Error('No Chrome found. Set CHROME to the path of Chrome or Chromium.')
  return found
}

const START_MS = 15_000
const KEY_CODES = { Backspace: 8, Tab: 9, Enter: 13, Escape: 27, ' ': 32, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowDown: 40, Delete: 46, '.': 190 }
const MODIFIERS = { alt: 1, ctrl: 2, shift: 8 }
// What Ctrl with these does is the browser's own; without a command a key press alone does not do it.
const COMMANDS = { x: 'cut', c: 'copy', v: 'paste' }

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Starts Chrome with one page of 1100 by 800. */
export async function startChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'md-colorize-chrome-'))
  const chrome = spawn(findChrome(), [
    '--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--disable-features=AnnotatedPageContentExtraction', 'about:blank'
  ])
  // However the tests end, the browser ends with them.
  const kill = () => chrome.kill('SIGKILL')
  process.on('exit', kill)
  const debugUrl = await new Promise((resolve, reject) => {
    let output = ''
    chrome.on('error', reject)
    chrome.stderr.on('data', (data) => {
      output += data
      const url = /ws:\/\/\S+/.exec(output)
      if (url) resolve(url[0])
    })
    setTimeout(() => reject(new Error(`Chrome did not start: ${output}`)), START_MS).unref()
  })
  const targets = await (await fetch(`http://${new URL(debugUrl).host}/json/list`)).json()
  const socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve) => (socket.onopen = resolve))

  /** Errors the page did not catch. */
  const errors = []
  const answers = new Map()
  let sent = 0
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? 'an error')
    answers.get(message.id)?.(message.result ?? message.error)
    answers.delete(message.id)
  }
  const send = (method, params = {}) => new Promise((resolve) => {
    answers.set(++sent, resolve)
    socket.send(JSON.stringify({ id: sent, method, params }))
  })
  await Promise.all([
    send('Runtime.enable'),
    send('Page.enable'),
    send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }),
    send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false })
  ])

  /** What `expression` is in the page. */
  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description)
    return result?.value
  }
  const mouse = (type, x, y) => send('Input.dispatchMouseEvent', {
    type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1
  })
  return {
    errors,
    send,
    evaluate,
    async open(url) {
      await send('Page.navigate', { url })
    },
    /** Presses `key`, with 'ctrl', 'alt' or 'shift' held. */
    async press(key, held) {
      const text = held === 'ctrl' || held === 'alt' ? undefined : key === 'Enter' ? '\r' : key.length === 1 ? key : undefined
      const press = {
        key,
        code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key === ' ' ? 'Space' : key,
        windowsVirtualKeyCode: KEY_CODES[key] ?? key.toUpperCase().charCodeAt(0),
        modifiers: MODIFIERS[held] ?? 0
      }
      const commands = held === 'ctrl' && COMMANDS[key] ? [COMMANDS[key]] : []
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, commands, ...press })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...press })
    },
    async clickAt(x, y) {
      await mouse('mouseMoved', x, y)
      await mouse('mousePressed', x, y)
      await mouse('mouseReleased', x, y)
      await wait(20)
    },
    /** Presses at `x`, `y` and keeps the button down until `release`. */
    async hold(x, y) {
      let at = [x, y]
      await mouse('mouseMoved', x, y)
      await mouse('mousePressed', x, y)
      return {
        async moveTo(x, y) {
          at = [x, y]
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 })
          await wait(20)
        },
        release: () => mouse('mouseReleased', ...at)
      }
    },
    async dragOver([left, top, right, bottom]) {
      const y = (top + bottom) / 2
      await mouse('mouseMoved', left, y)
      await mouse('mousePressed', left + 0.5, y)
      for (const x of [(left + right) / 2, right]) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 })
      await mouse('mouseReleased', right, y)
      await wait(40)
    },
    async stop() {
      socket.close()
      const gone = new Promise((resolve) => chrome.on('exit', resolve))
      kill()
      await gone
      process.off('exit', kill)
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}
